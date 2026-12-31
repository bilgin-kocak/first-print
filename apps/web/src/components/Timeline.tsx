import { useMemo, useState } from "react";
import { COMMERCE_ACCOUNT } from "@first-print/core";
import { readPeriod } from "../chain";
import { commerceAccount } from "../config";
import { GDP, type Deployment } from "../data";
import { periodName } from "../format";
import { onMore } from "../links";
import { useReadings } from "../readings";
import { gdpPeriods, nextFinal } from "../versions";
import { Growth } from "./Growth";
import { TamperPanel } from "./TamperPanel";
import { Ext, Section, Segments, Unread } from "./ui";

/**
 * The quarter whose estimates had other names, so the series on the live oracle has no place for
 * them.
 */
const CANCELLED = 20253;

/** GDP growth, the figure with a government hash: every version of one quarter at a time. */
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

  return (
    <Section
      id="timeline"
      title="US growth is checked against the government’s own hash"
      say={
        <>
          The Bureau of Economic Analysis (BEA) publishes US growth. Since August 2025 the{" "}
          <Ext href={commerceAccount(COMMERCE_ACCOUNT)}>US Commerce Department</Ext> has put the
          hash of almost every report on Stellar mainnet, in payment memos that contracts can’t
          read. Our programs sign a figure only if its report has that hash, and the oracle never
          replaces one that it has. From January 2027 the report is only a web page, and we don’t
          know yet what the department will hash then.
        </>
      }
    >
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
      <Growth period={period} deployments={deployments} read={read} now={now} />
      <div className="folds">
        <TamperPanel />
      </div>
    </Section>
  );
}
