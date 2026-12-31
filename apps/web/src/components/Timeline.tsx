import { useMemo, useState } from "react";
import { COMMERCE_ACCOUNT } from "@first-print/core";
import { readPeriod } from "../chain";
import { commerceAccount } from "../config";
import { GDP, type Deployment } from "../data";
import { periodName } from "../format";
import { onMore } from "../links";
import { useReadings } from "../readings";
import { gdpPeriods, nextFinal, recordsOf, versionRows } from "../versions";
import { Growth } from "./Growth";
import { TamperPanel } from "./TamperPanel";
import { Ext, Section, Segments, Unread } from "./ui";
import { VersionCard } from "./VersionCard";

/**
 * The quarter whose estimates had other names, so the series on the live oracle has no place for
 * them.
 */
const CANCELLED = 20253;

/** GDP growth, the figure with a government hash: one quarter as an example, then every version. */
export function Timeline({
  deployments,
  now,
}: {
  deployments: readonly Deployment[];
  now: bigint;
}) {
  const [deployment] = deployments;
  const periods = useMemo(() => gdpPeriods(deployment), [deployment]);
  const [picked, setPicked] = useState<number>();
  const period = periods.find((p) => p === picked) ?? periods[0] ?? 0;
  const calls = useMemo(
    () => deployment && { [period]: () => readPeriod(deployment, GDP.id, period) },
    [deployment, period],
  );
  const read = useReadings(calls, nextFinal)(period);
  const rows = versionRows(period, deployment);

  return (
    <Section
      id="timeline"
      title="US growth is checked against the government’s own hash"
      say={
        <>
          A temperature has no such proof. But since August 2025 the{" "}
          <Ext href={commerceAccount(COMMERCE_ACCOUNT)}>US Commerce Department</Ext> has put the
          hash of almost every GDP report on Stellar mainnet, in payment memos that contracts can’t
          read. Our programs sign a figure only if its report has that hash, and the oracle never
          replaces one that it has.
        </>
      }
    >
      <Growth deployments={deployments} />
      <p className="growth-next">
        <strong>This is about to change.</strong> From January 2027 BEA publishes GDP only as a web
        page. Our reader for that page is ready, but nobody knows yet what Commerce will hash.{" "}
        <a href="#limits">What happens if no hash comes</a>
      </p>
      <h3 className="versions-h">Check each version yourself</h3>
      <p className="versions-say">
        Each blue pattern is drawn from the hash that the Commerce Department posted. Press verify,
        and your browser prints the hash of the report’s PDF on top in red. Only the same file lines
        up. Inflation (PCE prices) comes from the same documents.
      </p>
      <div className="segments-row">
        <Segments
          aria-label="Quarter"
          options={periods}
          chosen={period}
          name={periodName}
          onChoose={setPicked}
        />
        {!periods.includes(CANCELLED) && (
          <span>
            BEA cancelled the first estimate of {periodName(CANCELLED)}.{" "}
            <a href={onMore("#evidence")}>That quarter’s story</a>
          </span>
        )}
      </div>
      {read.state === "failed" && <Unread what="The oracle" why={read.why} />}
      <div className="versions">
        {rows.map((row) => (
          <VersionCard
            key={`${row.period}-${row.label}`}
            row={row}
            deployment={deployment}
            now={now}
            chain={deployment && recordsOf(read, row.label)}
          />
        ))}
      </div>
      <div className="folds">
        <TamperPanel />
      </div>
    </Section>
  );
}
