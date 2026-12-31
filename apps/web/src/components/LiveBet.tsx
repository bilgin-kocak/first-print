import { settledOutcome } from "@first-print/chain/records";
import { useNow } from "../clock";
import { explorer } from "../config";
import type { Deployment } from "../data";
import { span } from "../format";
import { dayName, dayPairs } from "../weather";
import { Ext } from "./ui";

/**
 * New York's bets, in the first screen: the next one that is open, and when the last day's were
 * settled. The bet under this line is a replay, and these are not.
 */
export function LiveBet({ deployment }: { deployment: Deployment }) {
  const now = Number(useNow());
  const pairs = dayPairs(deployment);
  const next = pairs.find((p) => now < p.closesAt);
  if (!next) return null;
  const last = pairs.filter((p) => p.contests.every((c) => settledOutcome(c.record))).at(-1);
  const settled = last?.contests.at(-1)?.record.settle?.tx;
  const at = settled && deployment.txs?.find((t) => t.hash === settled)?.at;
  return (
    <p className="live-now">
      <strong>Live now:</strong> <a href="#bets">{next.question}</a> Bets close in{" "}
      {span(next.closesAt - now)}.
      {last && (
        <>
          {" "}
          {dayName(last.period)}’s two markets{" "}
          <Ext href={settled && explorer(deployment).tx(settled)}>settled by themselves</Ext>
          {at && ` ${span(now - Date.parse(at) / 1000)} ago`}.
        </>
      )}
    </p>
  );
}
