import { settledOutcome } from "@first-print/chain/records";
import { useNow } from "../clock";
import type { Deployment } from "../data";
import { span } from "../format";
import { onMore } from "../links";
import { dayPairs } from "../weather";

/** The next of New York's daily markets, beside a bet that is a replay. */
export function LiveBet({ deployment }: { deployment: Deployment }) {
  const now = Number(useNow());
  const pairs = dayPairs(deployment);
  const next = pairs.find((p) => now < p.closesAt);
  if (!next) return null;
  const settled = pairs.filter((p) => p.contests.every((c) => settledOutcome(c.record))).length;
  return (
    <p>
      <strong>This one is live:</strong> <a href={onMore("#weather")}>{next.question}</a> Betting
      closes in {span(next.closesAt - now)}. An hourly job settles one market on the evening report
      and one on the next morning’s
      {settled > 0 && `: ${settled} day${settled === 1 ? "" : "s"} so far`}.
    </p>
  );
}
