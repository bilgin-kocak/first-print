/**
 * Buys cover on testnet from the visitor's browser: one new account offers it, another pays the
 * price, and the contract compares the versions on the oracle and pays one of them. No wallet and
 * no real money, as in open-market.ts.
 */
import type { Outcome } from "@first-print/bindings/cover";
import { buyerGets, writerGets } from "@first-print/chain/payout";
import { coverPrice } from "@first-print/core";
import { Keypair } from "@stellar/stellar-sdk";
import type { CoverChain } from "./cover-chain";
import type { Coverable, CoverQuestion } from "./covered";
import { BEHIND_TRIES, after, newSteps, numbered, track, unlessDone, type Steps } from "./run";
import { NotFinal } from "./trouble";

const XLM = 10_000_000n;
/** What a run covers, in stroops. */
export const COVER = 100n * XLM;
/** Everything is sold at once, so the offer settles long before this. */
const OPEN_SECONDS = 600;

export interface CoverAsk {
  report: Coverable;
  question: CoverQuestion;
}

export type CoverStep = "accounts" | "open" | "buy" | "settle" | "pay";
const STEPS: readonly CoverStep[] = ["accounts", "open", "buy", "settle", "pay"];

export interface CoverRun extends Steps<CoverStep> {
  ask: CoverAsk;
  /** Public keys only. */
  you?: string;
  writer?: string;
  id?: bigint;
  /** What the visitor's account paid for the cover, in stroops. */
  premium?: bigint;
  outcome?: Outcome["tag"];
  /** What the contract paid to each of them, in stroops. */
  paid?: { you: bigint; writer: bigint };
}

/** What 100 XLM of cover on this question costs, in basis points of it. */
export const priceBps = (q: CoverQuestion) => BigInt(coverPrice(q.bucket) * 100);
/** The same in stroops. The price is a whole percentage, so nothing is rounded. */
const priceOf = (q: CoverQuestion) => (COVER * priceBps(q)) / 10_000n;

export const newCoverRun = (ask: CoverAsk): CoverRun => ({ ask, steps: newSteps(STEPS) });

/** The outcome once a node shows it. */
async function settledOutcome(chain: CoverChain, id: bigint): Promise<Outcome["tag"]> {
  for (let i = 1; ; i++) {
    const offer = await chain.offer(id).catch(() => undefined);
    if (offer && offer.outcome.tag !== "Open") return offer.outcome.tag;
    if (i === BEHIND_TRIES) throw new Error(`no node shows offer #${id} settled`);
    await chain.sleep(2_000);
  }
}

/** Plays one offer to the end. Never throws: a failure ends the run with `error`. */
export async function runCover(
  chain: CoverChain,
  ask: CoverAsk,
  report: (r: CoverRun) => void,
): Promise<CoverRun> {
  const t = track<CoverStep, CoverRun>(newCoverRun(ask), report);
  const { figure, period, first, later } = ask.report;
  const premium = priceOf(ask.question);
  try {
    const you = Keypair.random();
    const writer = Keypair.random();
    await t.step("accounts", async () => {
      const final = await chain.finalLabels(figure.series.id, period);
      if (![first, ...later].every((v) => final.includes(v.label))) throw new NotFinal();
      await Promise.all([chain.fund(you.publicKey()), chain.fund(writer.publicKey())]);
      t.set({ you: you.publicKey(), writer: writer.publicKey() });
    });

    const id = await t.step("open", async () => {
      const beaten = (tx: string, n: number) => t.landed("open", `try ${n} failed`, tx, true);
      const opened = await numbered(chain, beaten, async () => {
        const until = BigInt((await chain.ledgerTime()) + OPEN_SECONDS);
        const label = (name: string) => ({ tag: "Label" as const, values: [name] as const });
        return chain.open(writer, {
          oracle: chain.oracle,
          token: chain.token,
          series: figure.series.id,
          period,
          cmp: { tag: "Gt", values: undefined },
          threshold: BigInt(ask.question.above),
          scale: figure.series.scale,
          paid_on: label(first.label),
          later: later.map((v) => label(v.label)),
          writer: writer.publicKey(),
          limit: COVER,
          price_bps: priceBps(ask.question),
          sales_close_at: until,
          fallback_at: until,
        });
      });
      t.landed("open", `offer #${opened.id}`, opened.tx);
      t.set({ id: opened.id });
      return opened.id;
    });

    await t.step("buy", async () => {
      const bought = await unlessDone(
        chain,
        async () => (await chain.cover(id, you.publicKey())).amount > 0n,
        () => after(chain, "OfferUnknown", () => chain.buy(you, id, COVER)),
      );
      if (bought) t.landed("buy", "you: paid", bought.tx);
      t.set({ premium });
    });

    const outcome = await t.step("settle", async () => {
      const tx = await unlessDone(
        chain,
        async () => (await chain.offer(id)).outcome.tag !== "Open",
        // A node that hasn't seen the purchase still finds something to sell.
        () => after(chain, "SalesOpen", () => chain.settle(you, id)),
        "AlreadySettled",
      );
      if (tx) t.landed("settle", "settled", tx);
      const tag = await settledOutcome(chain, id);
      t.set({ outcome: tag });
      return tag;
    });

    await t.step("pay", async () => {
      const paid = {
        you: buyerGets(outcome, { amount: COVER, premium }),
        writer: writerGets(outcome, { terms: { limit: COVER }, sold: COVER, premiums: premium }),
      };
      const pays: Array<Promise<void>> = [];
      const pay = async (
        name: string,
        done: () => Promise<boolean>,
        call: () => Promise<{ tx: string }>,
      ) => {
        const sent = await unlessDone(
          chain,
          done,
          () => after(chain, "NotSettled", call),
          "NothingToPay",
        );
        if (sent) t.landed("pay", name, sent.tx);
      };
      // Each account sends its own, so that neither waits for the other's.
      if (paid.you > 0n)
        pays.push(
          pay(
            "you: paid",
            async () => (await chain.cover(id, you.publicKey())).paid,
            () => chain.payBuyer(you, id, you.publicKey()),
          ),
        );
      pays.push(
        pay(
          "writer: paid",
          async () => (await chain.offer(id)).writer_paid,
          () => chain.payWriter(writer, id),
        ),
      );
      await Promise.all(pays);
      t.set({ paid });
    });
  } catch (e) {
    t.stop(e);
  }
  return t.now();
}
