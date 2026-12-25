import { useMemo, useState } from "react";
import { COMMERCE_ACCOUNT } from "@first-print/core";
import { readPeriod } from "../chain";
import { commerceAccount } from "../config";
import { GDP, type Deployment } from "../data";
import { periodName } from "../format";
import { useReadings } from "../readings";
import { gdpPeriods, recordsOf, versionRows } from "../versions";
import { TamperPanel } from "./TamperPanel";
import { Ext, Unread } from "./ui";
import { VersionCard } from "./VersionCard";

/** The quarter whose estimates had other names, so the series on the live oracle has no place for them. */
const CANCELLED = 20253;

export function Timeline({ deployment, now }: { deployment?: Deployment; now: bigint }) {
  const periods = useMemo(() => gdpPeriods(deployment), [deployment]);
  const [picked, setPicked] = useState<number>();
  const period = periods.find((p) => p === picked) ?? periods[0] ?? 0;
  const calls = useMemo(() => deployment && { [period]: () => readPeriod(deployment, GDP.id, period) }, [deployment, period]);
  const read = useReadings(calls)(period);
  const rows = versionRows(period, deployment);

  return (
    <section id="timeline" className="band tint" aria-labelledby="timeline-h">
      <div className="wrap">
        <div className="say">
          <h2 id="timeline-h">Every version stays, and you can check each one</h2>
          <p>
            Since August 2025 the <Ext href={commerceAccount(COMMERCE_ACCOUNT)}>US Commerce Department</Ext> has posted the SHA-256 of
            its GDP releases on Stellar mainnet, in payment memos that contracts can’t read. Each blue pattern is drawn from that hash.
            Press verify, and your browser prints the hash of BEA’s PDF on top in red. Only the same file lines up.
          </p>
        </div>
        <div className="segments-row">
          <div className="segments" role="group" aria-label="Quarter">
            {periods.map((p) => (
              <button key={p} type="button" aria-pressed={p === period} onClick={() => setPicked(p)}>
                {periodName(p)}
              </button>
            ))}
          </div>
          {!periods.includes(CANCELLED) && (
            <span>
              BEA cancelled the first estimate of {periodName(CANCELLED)}. <a href="#evidence">That quarter’s story</a>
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
        <TamperPanel />
      </div>
    </section>
  );
}
