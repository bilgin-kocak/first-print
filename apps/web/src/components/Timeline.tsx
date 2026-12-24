import { useEffect, useMemo, useState } from "react";
import { readPeriod } from "../chain";
import { GDP, gdpPeriods, periodName, versionRows, type Deployment } from "../data";
import { VersionCard, type ChainView } from "./VersionCard";

export function Timeline({ deployment, now }: { deployment?: Deployment; now: bigint }) {
  const periods = useMemo(() => gdpPeriods(deployment), [deployment]);
  const [period, setPeriod] = useState(periods[0] ?? 0);
  const [chain, setChain] = useState<ChainView>({ state: "loading" });
  const rows = versionRows(period, deployment);

  useEffect(() => {
    if (!periods.includes(period) && periods[0] !== undefined) setPeriod(periods[0]);
  }, [periods, period]);

  useEffect(() => {
    if (!deployment) return;
    let live = true;
    setChain({ state: "loading" });
    readPeriod(deployment, GDP.id, period).then(
      (p) => live && setChain({ state: "ok", records: p.vintages }),
      (e: Error) => live && setChain({ state: "error", error: e.message }),
    );
    return () => {
      live = false;
    };
  }, [deployment, period]);

  return (
    <section id="timeline" aria-labelledby="timeline-h">
      <h2 id="timeline-h">Series timeline</h2>
      <p className="lede">
        {GDP.description}. The advance, second and third estimates are separate versions. The oracle keeps each one, in
        release order, and a market picks one by its policy.
      </p>
      <div className="tabs" role="tablist" aria-label="Quarter">
        {periods.map((p) => (
          <button key={p} role="tab" aria-selected={p === period} className={p === period ? "active" : ""} onClick={() => setPeriod(p)}>
            {periodName(p)}
          </button>
        ))}
      </div>
      {chain.state === "error" && deployment && <p className="warn small">Oracle read failed: {chain.error}</p>}
      <div className="versions">
        {rows.map((row, i) => (
          <div className="version-slot" key={row.label}>
            {i > 0 && (
              <span className="arrow" aria-hidden="true">
                →
              </span>
            )}
            <VersionCard
              row={row}
              deployment={deployment}
              now={now}
              chain={
                deployment
                  ? { ...chain, records: chain.records?.filter((v) => v.input.label === row.label) }
                  : undefined
              }
            />
          </div>
        ))}
      </div>
    </section>
  );
}
