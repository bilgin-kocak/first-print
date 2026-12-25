import { useEffect, useMemo, useState } from "react";
import { COMMERCE_ACCOUNT } from "@first-print/core";
import { readPeriod } from "../chain";
import { commerceAccount } from "../config";
import { GDP, gdpPeriods, periodName, versionRows, type Deployment } from "../data";
import { TamperPanel } from "./TamperPanel";
import { Ext, Status } from "./ui";
import { VersionCard, type ChainView } from "./VersionCard";

/** The quarter whose estimates had other names, so the series on the live oracle has no place for them. */
const CANCELLED = 20253;

export function Timeline({ deployment, now }: { deployment?: Deployment; now: bigint }) {
  const periods = useMemo(() => gdpPeriods(deployment), [deployment]);
  const [period, setPeriod] = useState(periods[0] ?? 0);
  const [read, setRead] = useState<ChainView & { of?: number }>({ state: "loading" });
  // What was read for one quarter says nothing about another.
  const chain: ChainView = read.of === period ? read : { state: "loading" };
  const rows = versionRows(period, deployment);

  useEffect(() => {
    if (!periods.includes(period) && periods[0] !== undefined) setPeriod(periods[0]);
  }, [periods, period]);

  useEffect(() => {
    if (!deployment) return;
    let live = true;
    readPeriod(deployment, GDP.id, period).then(
      (p) => live && setRead({ of: period, state: "ok", records: p.vintages }),
      (e: Error) => live && setRead({ of: period, state: "error", error: e.message }),
    );
    return () => {
      live = false;
    };
  }, [deployment, period]);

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
              <button key={p} type="button" aria-pressed={p === period} onClick={() => setPeriod(p)}>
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
        {chain.state === "error" && deployment && (
          <p className="read-failed">
            <Status tone="warn">Oracle read failed: {chain.error}</Status>
          </p>
        )}
        <div className="versions">
          {rows.map((row) => (
            <VersionCard
              key={`${row.period}-${row.label}`}
              row={row}
              deployment={deployment}
              now={now}
              chain={deployment ? { ...chain, records: chain.records?.filter((v) => v.input.label === row.label) } : undefined}
            />
          ))}
        </div>
        <TamperPanel />
      </div>
    </section>
  );
}
