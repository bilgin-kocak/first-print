/**
 * Settles one bet on both of its official numbers, on testnet and from the visitor's browser: one
 * contract holds 100 XLM for each number, and one call has it ask for both and pay. The contract is
 * the one that sends storm aid (examples/aid). No wallet and no real money.
 */
import type { Outcome } from "@first-print/bindings/aid";
import { Keypair } from "@stellar/stellar-sdk";
import type { AidChain } from "./aid-chain";
import { after, newSteps, numbered, track, unlessDone, type Steps } from "./run";

/** A question that two official versions of one number answer. */
export interface Bet {
  series: { id: string; scale: number };
  period: number;
  /** The two versions by their labels, the earlier one first. */
  labels: readonly [string, string];
  /** The bettor wins with at least this much, in the series' scale. */
  line: bigint;
}

/** What the bettor gets for each number that reaches the line, in stroops. */
export const STAKE = 100n * 10_000_000n;

/** Both numbers are final, so the bet is settled long before this. */
const FALLBACK_SECONDS = 3_600;

export type BetStep = "accounts" | "open" | "pay";
const STEPS: readonly BetStep[] = ["accounts", "open", "pay"];

export interface BetRun extends Steps<BetStep> {
  /** Public keys only: who puts the money in, and who gets it if a number reaches the line. */
  house?: string;
  bettor?: string;
  /** What the contract decided on each number, in the order of the bet's labels. */
  decided?: ReadonlyArray<Outcome["tag"]>;
  /** From the visitor's click until the payment was on the ledger. */
  seconds?: number;
}

export const newBetRun = (): BetRun => ({ steps: newSteps(STEPS) });

/**
 * Plays the bet to the end. `source` is the contract that it asks for the numbers. Never throws: a
 * failure ends the run with `error`.
 */
export async function runBothWays(
  chain: AidChain,
  source: string,
  { series, period, labels, line }: Bet,
  report: (r: BetRun) => void,
): Promise<BetRun> {
  const t = track<BetStep, BetRun>(newBetRun(), report);
  const began = Date.now();
  const [house, bettor] = [Keypair.random(), Keypair.random()];
  try {
    await t.step("accounts", async () => {
      await Promise.all([house, bettor].map((kp) => chain.fund(kp.publicKey())));
      t.set({ house: house.publicKey(), bettor: bettor.publicKey() });
    });

    const id = await t.step("open", async () => {
      const beaten = (tx: string, n: number) => t.landed("open", `try ${n} failed`, tx, true);
      const opened = await numbered(chain, beaten, async () =>
        chain.open(house, {
          oracle: source,
          series: series.id,
          period,
          cmp: { tag: "Gte", values: undefined },
          scale: series.scale,
          parts: labels.map((label) => ({
            on: [{ tag: "Label", values: [label] }],
            threshold: line,
            amount: STAKE,
          })),
          people: [bettor.publicKey()],
          fund: house.publicKey(),
          token: chain.tokens.XLM,
          fallback_at: BigInt((await chain.ledgerTime()) + FALLBACK_SECONDS),
        }),
      );
      t.landed("open", "the bet", opened.tx);
      return opened.id;
    });

    await t.step("pay", async () => {
      const paid = await unlessDone(
        chain,
        async () => (await chain.outcomes(id)).every((o) => o.tag !== "Waiting"),
        () => after(chain, "AidUnknown", () => chain.pay(house, id)),
        "NothingLeft",
      );
      const outcomes = paid?.outcomes ?? (await chain.outcomes(id));
      if (paid) t.landed("pay", "the settlement", paid.tx);
      t.set({
        decided: outcomes.map((o) => o.tag),
        seconds: Math.round((Date.now() - began) / 1000),
      });
    });
  } catch (e) {
    t.stop(e);
  }
  return t.now();
}
