import { settledOutcome } from "@first-print/chain/records";
import { Fragment } from "react";
import { useNow } from "../clock";
import { explorer } from "../config";
import type { Deployment } from "../data";
import { span } from "../format";
import { dayPairs } from "../weather";
import { Ext } from "./ui";

/** The next of New York's daily markets, and how the last one ended. The opening bet is a replay. */
export function LiveBet({ deployment }: { deployment: Deployment }) {
  const now = Number(useNow());
  const pairs = dayPairs(deployment);
  const next = pairs.find((p) => now < p.closesAt);
  if (!next) return null;
  const { tx } = explorer(deployment);
  const ended = pairs.filter((p) => p.contests.every((c) => settledOutcome(c.record)));
  const last = ended.at(-1);
  return (
    <p>
      <strong>Live now:</strong> <a href="#bets">{next.question}</a> Betting closes in{" "}
      {span(next.closesAt - now)}. An hourly job settles one market on the evening report and one on
      the next morning’s
      {last && (
        <>
          : {ended.length} day{ended.length === 1 ? "" : "s"} so far, the last one{" "}
          {last.contests.map(({ record }, i) => (
            <Fragment key={record.id}>
              {i > 0 && " and "}
              <Ext href={record.settle?.tx && tx(record.settle.tx)}>{settledOutcome(record)}</Ext>
            </Fragment>
          ))}
        </>
      )}
      .
    </p>
  );
}
