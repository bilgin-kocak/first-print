/**
 * Opens a real market on testnet from the visitor's browser, bets both sides,
 * settles it through the oracle and pays out. The accounts are made for one
 * run, funded by friendbot and never stored, so there is no wallet and no real
 * money. PLAN C19.
 */
import type { Market, Policy, Position, Side, Terms } from "@first-print/bindings/market";
import { marketClient } from "@first-print/chain/clients";
import { writeNetwork, type Net } from "@first-print/chain/network";
import { ContractCallError, TransactionFailedError, fund, nativeSac, read, rpcServer, send } from "@first-print/chain/tx";
import { Keypair } from "@stellar/stellar-sdk";
import { rpcUrl } from "./config";
import type { Deployment } from "./data";
import type { Figure } from "./figures";
import { CMP_WORDS, type Cmp } from "./question";
import { trouble } from "./trouble";

/** 100 test XLM on each side. Friendbot gives each account 10,000. */
export const STAKE = 1_000_000_000n;
/** Time for the create and both bets to land; a testnet ledger closes about every 5 s. */
const BETTING_SECONDS = 35;
/** Two visitors who create at the same moment simulate the same market number, and only one of them gets it. */
const CREATE_TRIES = 5;
/** After this the contract voids a market whose rule still has no final answer. */
const RESOLVE_SECONDS = 15;
/** Give up on settling this long after the deadline. */
const PATIENCE_SECONDS = 90;

export interface MarketAsk {
  figure: Figure;
  period: number;
  cmp: Cmp;
  threshold: bigint;
  policy: Policy;
  /** The rule in words, for the page. */
  rule: string;
  side: Side["tag"];
}

/** Everything a run needs from the network, so tests can stand in for it. */
export interface MarketChain {
  oracle: string;
  token: string;
  /** Close time of the latest ledger, in unix seconds. The visitor's clock may be wrong. */
  ledgerTime(): Promise<number>;
  fund(publicKey: string): Promise<void>;
  create(kp: Keypair, terms: Terms): Promise<{ id: bigint; tx: string }>;
  bet(kp: Keypair, id: bigint, side: Side, amount: bigint): Promise<string>;
  settle(kp: Keypair, id: bigint): Promise<string>;
  claim(kp: Keypair, id: bigint): Promise<{ amount: bigint; tx: string }>;
  market(id: bigint): Promise<Market>;
  /** What an account has staked on each side, and whether it has been paid. */
  position(id: bigint, publicKey: string): Promise<Position>;
  sleep(ms: number): Promise<void>;
}

export type StepId = "accounts" | "create" | "bets" | "settle" | "pay";

export interface Step {
  id: StepId;
  state: "todo" | "doing" | "done" | "failed";
  txs: Array<{ label: string; hash: string }>;
}

export interface Run {
  question: string;
  ask: MarketAsk;
  steps: Step[];
  /** Public keys only. */
  you?: string;
  other?: string;
  marketId?: bigint;
  /** When betting closes, on the visitor's own clock (ms). */
  closesAtMs?: number;
  /** The settled market, read back from the contract. */
  market?: Market;
  /** What the contract paid the visitor and the other account, in stroops. */
  paid?: { you: bigint; other: bigint };
  /** What stopped the run, in words. */
  error?: string;
}

const STEPS: readonly StepId[] = ["accounts", "create", "bets", "settle", "pay"];

export function marketQuestion({ figure, period, cmp, threshold }: Pick<MarketAsk, "figure" | "period" | "cmp" | "threshold">): string {
  return `${figure.ask(period)} ${CMP_WORDS[cmp]} ${figure.threshold(threshold)}?`;
}

export function newRun(ask: MarketAsk): Run {
  return { ask, question: marketQuestion(ask), steps: STEPS.map((id) => ({ id, state: "todo", txs: [] })) };
}

/** True once a run has nothing more to do. */
export const finished = (r: Run) => r.error !== undefined || r.steps.every((s) => s.state === "done");

const unwrapped = <T>(what: string, r: unknown): T => {
  const v = r && typeof r === "object" && "unwrap" in r ? (r as { unwrap(): unknown }).unwrap() : r;
  if (typeof v !== "bigint") throw new Error(`${what} returned ${String(v)}`);
  return v as T;
};

/** The network of `d`. Refuses any but testnet and local. */
export function netOf(d: Deployment): Net {
  const net: Net = { ...writeNetwork({ WRITE_NETWORK: d.network }), rpcUrl: rpcUrl(d) };
  if (net.passphrase !== d.network_passphrase) throw new Error(`${d.file} is not on ${net.name}`);
  return net;
}

/** The market contract of `d`. */
export function marketChain(d: Deployment): MarketChain {
  const oracle = d.contracts?.oracle?.id;
  const contractId = d.contracts?.market?.id;
  if (!oracle || !contractId) throw new Error(`${d.file} has no market contract`);
  const net = netOf(d);
  const client = (kp?: Keypair) => marketClient(net, contractId, kp);
  return {
    oracle,
    token: nativeSac(net),
    ledgerTime: async () => Number((await rpcServer(net).getLatestLedger()).closeTime),
    fund: async (pk) => {
      await fund(net, pk, { attempts: 4, delayMs: 2_000 });
    },
    create: async (kp, terms) => {
      const r = await send(net, "create", client(kp).create({ creator: kp.publicKey(), terms }));
      return { id: unwrapped<bigint>("create", r.result), tx: r.record.hash };
    },
    bet: async (kp, id, side, amount) => (await send(net, "bet", client(kp).bet({ user: kp.publicKey(), id, side, amount }))).record.hash,
    settle: async (kp, id) => (await send(net, "settle", client(kp).settle({ id }))).record.hash,
    claim: async (kp, id) => {
      const r = await send(net, "claim", client(kp).claim({ user: kp.publicKey(), id }));
      return { amount: unwrapped<bigint>("claim", r.result), tx: r.record.hash };
    },
    market: (id) => read<Market>("market", client().market({ id })),
    position: (id, user) => read<Position>("position", client().position({ id, user })),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  };
}

const side = (tag: Side["tag"]): Side => ({ tag, values: undefined });

/** Settles once the contract allows it. Simulating first means an early try costs nothing. */
async function settleWhenReady(chain: MarketChain, kp: Keypair, id: bigint, resolveBy: number): Promise<string | undefined> {
  for (;;) {
    // Without an answer the next try decides.
    const now = await chain.ledgerTime().catch(() => 0);
    try {
      return await chain.settle(kp, id);
    } catch (e) {
      const why = e instanceof ContractCallError ? e.contractError : undefined;
      // Anyone may settle, so someone else may have been first.
      if (why === "AlreadySettled") return undefined;
      if (why !== "NotReady" || now > resolveBy + PATIENCE_SECONDS) throw e;
      await chain.sleep(2_000);
    }
  }
}

/** Plays one market to the end, reporting after every change. Never throws: a failure ends the run with `error`. */
export async function runMarket(chain: MarketChain, ask: MarketAsk, report: (r: Run) => void): Promise<Run> {
  let run = newRun(ask);
  const set = (change: Partial<Run>) => {
    run = { ...run, ...change };
    report(run);
  };
  const setStep = (id: StepId, change: Partial<Step>) =>
    set({ steps: run.steps.map((s) => (s.id === id ? { ...s, ...change } : s)) });
  const landed = (id: StepId, label: string, hash: string) =>
    setStep(id, { txs: [...run.steps.find((s) => s.id === id)!.txs, { label, hash }] });
  async function step<T>(id: StepId, work: () => Promise<T>): Promise<T> {
    setStep(id, { state: "doing" });
    const v = await work();
    setStep(id, { state: "done" });
    return v;
  }

  try {
    const you = Keypair.random();
    const other = Keypair.random();
    await step("accounts", async () => {
      await Promise.all([chain.fund(you.publicKey()), chain.fund(other.publicKey())]);
      set({ you: you.publicKey(), other: other.publicKey() });
    });

    const { id, resolveBy } = await step("create", async () => {
      for (let attempt = 1; ; attempt++) {
        const closes = (await chain.ledgerTime()) + BETTING_SECONDS;
        const closesAtMs = Date.now() + BETTING_SECONDS * 1000;
        try {
          const created = await chain.create(you, {
            oracle: chain.oracle,
            token: chain.token,
            series: ask.figure.series.id,
            period: ask.period,
            policy: ask.policy,
            cmp: { tag: ask.cmp, values: undefined },
            threshold: ask.threshold,
            scale: ask.figure.series.scale,
            betting_closes_at: BigInt(closes),
            resolve_by: BigInt(closes + RESOLVE_SECONDS),
            question: run.question,
          });
          landed("create", `market #${created.id}`, created.tx);
          set({ marketId: created.id, closesAtMs });
          return { id: created.id, resolveBy: closes + RESOLVE_SECONDS };
        } catch (e) {
          if (!(e instanceof TransactionFailedError) || e.status !== "FAILED" || attempt >= CREATE_TRIES) throw e;
          landed("create", `try ${attempt} failed`, e.hash);
          await chain.sleep(1_000 + Math.random() * 6_000);
        }
      }
    });

    const otherSide = ask.side === "Yes" ? "No" : "Yes";
    await step("bets", () =>
      Promise.all([
        chain.bet(you, id, side(ask.side), STAKE).then((tx) => landed("bets", `you: ${ask.side.toUpperCase()}`, tx)),
        chain.bet(other, id, side(otherSide), STAKE).then((tx) => landed("bets", `other account: ${otherSide.toUpperCase()}`, tx)),
      ]),
    );

    const market = await step("settle", async () => {
      const tx = await settleWhenReady(chain, you, id, resolveBy);
      if (tx) landed("settle", "settled", tx);
      const m = await chain.market(id);
      if (m.state.tag === "Open") throw new Error(`market #${id} is still open`);
      set({ market: m });
      return m;
    });

    await step("pay", async () => {
      const paid = { you: 0n, other: 0n };
      const owed = (tag: Side["tag"]) => market.state.tag === "Void" || (market.state.tag === "Resolved" && market.state.values[0].tag === tag);
      const pay = async (who: "you" | "other", kp: Keypair, label: string) => {
        const c = await chain.claim(kp, id);
        paid[who] = c.amount;
        landed("pay", label, c.tx);
      };
      const verb = market.state.tag === "Void" ? "refunded" : "paid";
      await Promise.all([
        ...(owed(ask.side) ? [pay("you", you, `you: ${verb}`)] : []),
        ...(owed(otherSide) ? [pay("other", other, `other account: ${verb}`)] : []),
      ]);
      set({ paid });
    });
  } catch (e) {
    set({
      error: trouble(e),
      steps: run.steps.map((s) => (s.state === "doing" ? { ...s, state: "failed" } : s)),
    });
  }
  return run;
}
