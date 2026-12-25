/** What the market contract pays, worked out here to show it or to check it. */
import type { Market, Position } from "@first-print/bindings/market";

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
