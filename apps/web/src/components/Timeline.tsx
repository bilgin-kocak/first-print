import { useMemo, useState } from "react";
import { COMMERCE_ACCOUNT } from "@first-print/core";
import { readPeriod } from "../chain";
import { commerceAccount } from "../config";
import { GDP, type Deployment } from "../data";
import { periodName } from "../format";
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
      tint
      title="US growth is checked against the government’s own hash"
      say={
        <>
          Since August 2025 the{" "}
          <Ext href={commerceAccount(COMMERCE_ACCOUNT)}>US Commerce Department</Ext> has posted
          hashes of its GDP reports on Stellar mainnet, in payment memos that contracts can’t read.
          First Print records a figure only if its report has the posted hash, and never replaces
          one that is there.
        </>
      }
    >
      <Growth deployments={deployments} />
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
            <a href="#evidence">That quarter’s story</a>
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
