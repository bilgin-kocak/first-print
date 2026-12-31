/** What the market and the cover contract pay, worked out here to show it or to check it. */
import type { Cover, Offer } from "@first-print/bindings/cover";
import type { Market, Position } from "@first-print/bindings/market";
import type { CoverOutcome } from "./records";

/** Winners share both pools by stake, rounded down, and a void market gives every stake back. */
export function payout(
  m: Pick<Market, "state" | "yes_pool" | "no_pool">,
  p: Pick<Position, "yes" | "no">,
): bigint {
  if (m.state.tag === "Open") return 0n;
  if (m.state.tag === "Void") return p.yes + p.no;
  const [stake, winning] =
    m.state.values[0].tag === "Yes" ? [p.yes, m.yes_pool] : [p.no, m.no_pool];
  return stake === 0n ? 0n : (stake * (m.yes_pool + m.no_pool)) / winning;
}

/** A buyer of cover gets what it bought if the answer changed, and its price back in a refund. */
export function buyerGets(outcome: CoverOutcome, held: Pick<Cover, "amount" | "premium">): bigint {
  if (outcome === "Changed") return held.amount;
  return outcome === "Refund" ? held.premium : 0n;
}

/** The writer of cover gets what it paid in and the premiums, less what the buyers get. */
export function writerGets(
  outcome: CoverOutcome,
  { terms, sold, premiums }: Pick<Offer, "sold" | "premiums"> & { terms: { limit: bigint } },
): bigint {
  if (outcome === "Refund") return terms.limit;
  return terms.limit + premiums - (outcome === "Changed" ? sold : 0n);
}
