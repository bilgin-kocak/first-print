/**
 * Opens a real market on testnet from the visitor's browser, bets both sides,
 * settles it through the oracle and pays out. The accounts are made for one
 * run, funded by friendbot and never stored, so there is no wallet and no real
 * money. PLAN C19.
 */
import type { Market, Policy, Side } from "@first-print/bindings/market";
import { payout } from "@first-print/chain/payout";
import { ContractCallError, TransactionFailedError } from "@first-print/chain/tx";
import { Keypair } from "@stellar/stellar-sdk";
import type { Figure } from "./figures";
import type { MarketChain } from "./market-chain";
import { CMP_WORDS, verdictOf, type Cmp } from "./question";
import { trouble, unclear } from "./trouble";

/** 100 test XLM on each side. Friendbot gives each account 10,000. */
export const STAKE = 1_000_000_000n;
/**
 * Time for the create and both bets to land. A testnet ledger closes about every 5 s, so this is
 * enough unless the network is slow to answer. Then the run opens another market with twice as long.
 */
const BETTING_SECONDS = 35;
/**
 * Two visitors who create at the same moment simulate the same market number, and only one of them
 * gets it.
 */
const CREATE_TRIES = 5;
/** After this the contract voids a market whose rule still has no final answer. */
const RESOLVE_SECONDS = 15;
/** Give up on settling this long after the deadline. */
const PATIENCE_SECONDS = 90;
/** A node can be a ledger or two behind the one that took our last transaction. */
const BEHIND_TRIES = 6;
/** How often to make a call when the network doesn't say what became of it. */
const LOST_TRIES = 4;
/** By then a call that did get through shows on the ledger. */
const LOST_WAIT_MS = 6_000;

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

export type StepId = "accounts" | "create" | "bets" | "settle" | "pay";

export interface Step {
  id: StepId;
  state: "todo" | "doing" | "done" | "failed";
  /** `lost`: a create that another market got ahead of, so it was tried again. */
  txs: Array<{ label: string; hash: string; lost?: boolean }>;
}

export interface Run {
  question: string;
  ask: MarketAsk;
  steps: Step[];
  /** Public keys only. */
  you?: string;
  other?: string;
  marketId?: bigint;
  /** A first market that closed before both bets were in. */
  late?: bigint;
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

export function marketQuestion({
  figure,
  period,
  cmp,
  threshold,
}: Pick<MarketAsk, "figure" | "period" | "cmp" | "threshold">): string {
  return `${figure.ask(period)} ${CMP_WORDS[cmp]} ${figure.threshold(threshold)}?`;
}

export function newRun(ask: MarketAsk): Run {
  return {
    ask,
    question: marketQuestion(ask),
    steps: STEPS.map((id) => ({ id, state: "todo", txs: [] })),
  };
}

/** True once a run has nothing more to do. */
export const finished = (r: Run) =>
  r.error !== undefined || r.steps.every((s) => s.state === "done");

const side = (tag: Side["tag"]): Side => ({ tag, values: undefined });

/**
 * Makes a call that needs what our last transaction changed. A node that is behind still refuses it
 * with `early`, before anything is sent.
 */
async function after<T>(chain: MarketChain, early: string, call: () => Promise<T>): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await call();
    } catch (e) {
      if (!(e instanceof ContractCallError) || e.contractError !== early || i === BEHIND_TRIES)
        throw e;
      await chain.sleep(2_000);
    }
  }
}

/**
 * Makes a call again if its answer got lost, but only while the contract shows that it isn't done.
 * Returns nothing if it is. An account's transactions are numbered, so of two that are on their way
 * at the same time, only one can land.
 */
async function unlessDone<T>(
  chain: MarketChain,
  done: () => Promise<boolean>,
  call: () => Promise<T>,
): Promise<T | undefined> {
  for (let i = 1; ; i++) {
    try {
      if (i > 1 && (await done())) return undefined;
      return await call();
    } catch (e) {
      if (!unclear(e) || i === LOST_TRIES) throw e;
      await chain.sleep(LOST_WAIT_MS);
    }
  }
}

/** True if a bet came after the close. A node refuses it, or it's sent and fails on the ledger. */
const tooLate = (e: unknown) =>
  (e instanceof ContractCallError && e.contractError === "BettingClosed") ||
  (e instanceof TransactionFailedError && e.status === "FAILED");

/** The market once a node shows it settled. */
async function settledMarket(chain: MarketChain, id: bigint): Promise<Market> {
  for (let i = 1; ; i++) {
    const m = await chain.market(id).catch(() => undefined);
    if (m && m.state.tag !== "Open") return m;
    if (i === BEHIND_TRIES) throw new Error(`no node shows market #${id} settled`);
    await chain.sleep(2_000);
  }
}

/**
 * Settles once the contract allows it. Simulating first means an early try costs nothing. Returns
 * nothing if the market turns out to be settled already: anyone may do it, and our own call can go
 * through although its answer gets lost.
 */
async function settleWhenReady(
  chain: MarketChain,
  kp: Keypair,
  id: bigint,
  resolveBy: number,
): Promise<string | undefined> {
  for (let lost = 0; ;) {
    // Without an answer the next try decides.
    const now = await chain.ledgerTime().catch(() => 0);
    try {
      return await chain.settle(kp, id);
    } catch (e) {
      const why = e instanceof ContractCallError ? e.contractError : undefined;
      if (why === "NotReady" && now <= resolveBy + PATIENCE_SECONDS) {
        await chain.sleep(2_000);
        continue;
      }
      const m = await chain.market(id).catch(() => undefined);
      if (why === "AlreadySettled" || (m && m.state.tag !== "Open")) return undefined;
      if (!unclear(e) || ++lost === LOST_TRIES) throw e;
      await chain.sleep(LOST_WAIT_MS);
    }
  }
}

/**
 * Plays one market to the end, reporting after every change. Never throws: a failure ends the run
 * with `error`.
 */
export async function runMarket(
  chain: MarketChain,
  ask: MarketAsk,
  report: (r: Run) => void,
): Promise<Run> {
  let run = newRun(ask);
  const set = (change: Partial<Run>) => {
    run = { ...run, ...change };
    report(run);
  };
  const setStep = (id: StepId, change: Partial<Step>) =>
    set({ steps: run.steps.map((s) => (s.id === id ? { ...s, ...change } : s)) });
  const landed = (id: StepId, label: string, hash: string, lost?: boolean) =>
    setStep(id, { txs: [...run.steps.find((s) => s.id === id)!.txs, { label, hash, lost }] });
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

    const create = async (seconds: number) => {
      for (let attempt = 1; ; attempt++) {
        try {
          const closes = (await chain.ledgerTime()) + seconds;
          const closesAtMs = Date.now() + seconds * 1000;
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
          // If only the answer got lost, there may be a market already. It stays empty.
          const beaten = e instanceof TransactionFailedError && e.status === "FAILED";
          if (!(beaten || unclear(e)) || attempt >= CREATE_TRIES) throw e;
          if (beaten) landed("create", `try ${attempt} failed`, e.hash, true);
          await chain.sleep(1_000 + Math.random() * 6_000);
        }
      }
    };

    const otherSide = ask.side === "Yes" ? "No" : "Yes";
    const bets = async (id: bigint) => {
      const bet = async (kp: Keypair, on: Side["tag"], who: string) => {
        const staked = async () => {
          const p = await chain.position(id, kp.publicKey());
          return p.yes + p.no > 0n;
        };
        const tx = await unlessDone(chain, staked, () =>
          after(chain, "MarketNotFound", () => chain.bet(kp, id, side(on), STAKE)),
        );
        if (tx) landed("bets", `${who}: ${on.toUpperCase()}`, tx);
      };
      const both = [bet(you, ask.side, "you"), bet(other, otherSide, "other account")];
      try {
        await Promise.all(both);
      } catch (e) {
        // The run goes on after this one, so the other bet has to be in or lost by then.
        if (tooLate(e)) await Promise.allSettled(both);
        throw e;
      }
    };

    let { id, resolveBy } = await step("create", () => create(BETTING_SECONDS));
    try {
      await step("bets", () => bets(id));
    } catch (e) {
      if (!tooLate(e)) throw e;
      const landedLate = run.steps.find((s) => s.id === "bets")!.txs;
      const txs = landedLate.map((t) => ({ ...t, label: `${t.label}, market #${id}` }));
      setStep("bets", { state: "todo", txs });
      set({ late: id });
      ({ id, resolveBy } = await step("create", () => create(2 * BETTING_SECONDS)));
      await step("bets", () => bets(id));
    }

    const market = await step("settle", async () => {
      const tx = await settleWhenReady(chain, you, id, resolveBy);
      if (tx) landed("settle", "settled", tx);
      const m = await settledMarket(chain, id);
      set({ market: m });
      return m;
    });

    await step("pay", async () => {
      const paid = { you: 0n, other: 0n };
      const owed = (tag: Side["tag"]) =>
        payout(market, { yes: tag === "Yes" ? STAKE : 0n, no: tag === "No" ? STAKE : 0n });
      const pay = async (who: "you" | "other", kp: Keypair, due: bigint, label: string) => {
        const collected = async () => (await chain.position(id, kp.publicKey())).claimed;
        const c = await unlessDone(chain, collected, () =>
          after(chain, "NotSettled", () => chain.claim(kp, id)),
        );
        paid[who] = c?.amount ?? due;
        if (c) landed("pay", label, c.tx);
      };
      const verb = verdictOf(market) === "VOID" ? "refunded" : "paid";
      const [mine, theirs] = [owed(ask.side), owed(otherSide)];
      await Promise.all([
        ...(mine ? [pay("you", you, mine, `you: ${verb}`)] : []),
        ...(theirs ? [pay("other", other, theirs, `other account: ${verb}`)] : []),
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
