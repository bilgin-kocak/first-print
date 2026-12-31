import type { PeriodState } from "@first-print/bindings/oracle";
import { explorer } from "../config";
import { GDP, type Deployment } from "../data";
import { GDP_GROWTH } from "../figures";
import { periodName } from "../format";
import { CMP_WORDS, askablePeriods, growthQuestion, testMarket } from "../question";
import type { Reading } from "../readings";
import { recordsOf, versionRows } from "../versions";
import { VersionCard } from "./VersionCard";

/** One quarter: a question about its growth, and every official estimate with the answer it gives. */
export function Growth({
  period,
  deployments,
  read,
  now,
}: {
  period: number;
  deployments: readonly Deployment[];
  /** The oracle's records of the quarter. */
  read: Reading<PeriodState>;
  now: bigint;
}) {
  const [deployment] = deployments;
  const demo = deployments.find((d) => d.kind === "demo");
  const asks = growthQuestion(deployment, period);
  const first = deployment && askablePeriods(deployment, GDP).at(-1);
  return (
    <>
      <h3 className="versions-h">
        {asks
          ? `${GDP_GROWTH.ask(period)} ${CMP_WORDS[asks.cmp]} ${GDP_GROWTH.threshold(asks.threshold)}?`
          : `BEA’s estimates for ${periodName(period)}`}
      </h3>
      <p className="versions-say">
        {asks?.split &&
          "Every one of these figures is official, so the one that a contract names decides who gets paid. We drew the line where they disagree. "}
        {first &&
          period < first &&
          `The oracle starts with ${periodName(first)}, so these estimates aren’t on it. `}
        Each blue pattern is drawn from the hash that the Commerce Department posted. Press verify,
        and your browser prints the hash of the report’s PDF over it in red. If the two are the
        same, they make one dark pattern.
      </p>
      <div className="versions">
        {versionRows(period, deployment).map((row) => {
          const market = asks && testMarket(demo, { ...asks, period, label: row.label });
          return (
            <VersionCard
              key={`${period}-${row.label}`}
              row={row}
              deployment={deployment}
              now={now}
              chain={deployment && recordsOf(read, row.label)}
              asks={asks}
              market={market && { outcome: market.outcome, href: explorer(demo).tx(market.tx) }}
            />
          );
        })}
      </div>
    </>
  );
}
