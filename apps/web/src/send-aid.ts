/**
 * Sends storm aid on testnet from the visitor's browser: a new fund pays into the contract for ten
 * new accounts, and one call has the contract ask the oracle for both official figures and pay them
 * all. No wallet and no real money, as in open-market.ts.
 */
import type { Outcome } from "@first-print/bindings/aid";
import { TransactionFailedError } from "@first-print/chain/tx";
import { Keypair } from "@stellar/stellar-sdk";
import {
  FAMILIES,
  LINE,
  TOTAL,
  VERSION,
  printsOf,
  share,
  type Plan,
  type Print,
  type Storm,
} from "./aid";
import type { AidChain, Coin } from "./aid-chain";
import { STORMS } from "./data";
import { BEHIND_TRIES, after, newSteps, numbered, track, unlessDone, type Steps } from "./run";
import { NotFinal } from "./trouble";

/** Both figures are final, so the aid is decided long before this. */
const FALLBACK_SECONDS = 3_600;

export interface AidAsk {
  storm: Storm;
  plan: Plan;
}

export type AidStep = "accounts" | "open" | "pay";
const STEPS: readonly AidStep[] = ["accounts", "open", "pay"];

export interface AidRun extends Steps<AidStep> {
  ask: AidAsk;
  coin?: Coin;
  /** Public keys only. */
  fund?: string;
  families?: readonly string[];
  id?: bigint;
  /** What the contract decided on each figure that the plan names. */
  decided?: Partial<Record<Print, Outcome["tag"]>>;
  /** From the visitor's click until the payment was on the ledger. */
  seconds?: number;
  /** What each family's account holds, read from the ledger. */
  holds?: ReadonlyArray<bigint | undefined>;
  /** What the network charged for the payment, in stroops. */
  fee?: bigint;
}

export const newAidRun = (ask: AidAsk): AidRun => ({ ask, steps: newSteps(STEPS) });

/** What the families' accounts hold. Waits a little for a node that hasn't seen the payment yet. */
async function holdings(
  chain: AidChain,
  coin: Coin,
  families: readonly string[],
  each: bigint,
): Promise<AidRun["holds"]> {
  for (let i = 1; ; i++) {
    const held = await chain.received(coin, families).catch(() => undefined);
    if (held?.every((h) => h === each) || i === BEHIND_TRIES) return held;
    await chain.sleep(1_000);
  }
}

/** Plays one storm to the end. Never throws: a failure ends the run with `error`. */
export async function runAid(
  chain: AidChain,
  ask: AidAsk,
  report: (r: AidRun) => void,
): Promise<AidRun> {
  const t = track<AidStep, AidRun>(newAidRun(ask), report);
  const { storm, plan } = ask;
  const prints = printsOf(plan);
  const began = Date.now();
  try {
    const fund = Keypair.random();
    const people = Array.from({ length: FAMILIES }, () => Keypair.random());
    const families = people.map((p) => p.publicKey());

    const coin = await t.step("accounts", async () => {
      const [final] = await Promise.all([
        chain.finalLabels(STORMS.id, storm.period),
        chain.fund(fund.publicKey()),
      ]);
      if (!prints.every((p) => final.includes(VERSION[p].label))) throw new NotFinal();
      const prepare = async (coin: Coin) => {
        const tx = await unlessDone(
          chain,
          async () => (await chain.received(coin, families)).every((held) => held !== undefined),
          () => chain.prepare(fund, people, coin, TOTAL),
        );
        if (tx) t.landed("accounts", "accounts", tx);
        t.set({ coin, fund: fund.publicKey(), families });
        return coin;
      };
      try {
        return await prepare("USDC");
      } catch (e) {
        // Nobody sold it. Test XLM shows the same.
        if (!(e instanceof TransactionFailedError && e.status === "FAILED")) throw e;
        return prepare("XLM");
      }
    });

    const id = await t.step("open", async () => {
      const beaten = (tx: string, n: number) => t.landed("open", `try ${n} failed`, tx, true);
      const opened = await numbered(chain, beaten, async () => {
        const now = await chain.ledgerTime();
        // A node that hasn't seen the purchase finds no USDC with the fund.
        return after(chain, "TrustlineMissingError", () =>
          chain.open(fund, {
            oracle: chain.oracle,
            series: STORMS.id,
            period: storm.period,
            cmp: { tag: "Lte", values: undefined },
            scale: STORMS.scale,
            parts: prints.map((p) => ({
              on: [VERSION[p].policy],
              threshold: LINE,
              amount: share(plan),
            })),
            people: families,
            fund: fund.publicKey(),
            token: chain.tokens[coin],
            fallback_at: BigInt(now + FALLBACK_SECONDS),
          }),
        );
      });
      t.landed("open", `aid #${opened.id}`, opened.tx);
      t.set({ id: opened.id });
      return opened.id;
    });

    await t.step("pay", async () => {
      const paid = await unlessDone(
        chain,
        async () => (await chain.outcomes(id)).every((o) => o.tag !== "Waiting"),
        () => after(chain, "AidUnknown", () => chain.pay(fund, id)),
        "NothingLeft",
      );
      const outcomes = paid?.outcomes ?? (await chain.outcomes(id));
      const decided = Object.fromEntries(prints.map((p, i) => [p, outcomes[i]?.tag]));
      if (paid) t.landed("pay", "payment", paid.tx);
      t.set({ decided, seconds: Math.round((Date.now() - began) / 1000) });
      const each = share(plan) * BigInt(outcomes.filter((o) => o.tag === "Paid").length);
      const [holds, fee] = await Promise.all([
        holdings(chain, coin, families, each),
        paid && chain.fee(paid.tx).catch(() => undefined),
      ]);
      t.set({ holds, fee });
    });
  } catch (e) {
    t.stop(e);
  }
  return t.now();
}
