import { useEffect, useMemo, useState, type CSSProperties } from "react";
import kalshi from "../../../../fixtures/markets/jobs-june-2025.json";
import { readPeriod } from "../chain";
import { explorer } from "../config";
import { LABEL_NAMES, PAYEMS, PAYEMS_PERIOD, jobs, monthName, payrollRows, type Deployment, type PayrollRow } from "../data";
import { JOBS } from "../figures";
import { askLink } from "../links";
import { versionStatus, type ChainView } from "./VersionCard";
import { Ext, Fold, Hash, Stamp, Status, day, utc } from "./ui";

interface Row extends PayrollRow {
  value?: string;
}

function PayrollLine({ row, low, high, deployment, chain, now }: { row: Row; low: number; high: number; deployment?: Deployment; chain?: ChainView; now: bigint }) {
  const ex = explorer(deployment);
  const { doc } = row;
  const record = row.records.at(-1);
  const live = chain?.records?.filter((v) => v.status.tag !== "Voided").at(-1);
  const voided = chain?.records?.filter((v) => v.status.tag === "Voided") ?? [];
  const value = live ? live.input.value.toString() : row.value;
  const status = versionStatus({ live, chain, recorded: Boolean(record), released: Boolean(doc || record), deployment, now });
  const anchored = live?.input.anchor.tier.tag === "GovAnchored";
  const n = Number(value ?? 0);
  const span = high - low;
  const bar = { "--zero": -low / span, "--size": Math.abs(n) / span } as CSSProperties;

  return (
    <article className="payroll" aria-label={`${row.label} ${PAYEMS_PERIOD}`}>
      <div>
        <h3>{LABEL_NAMES[row.label] ?? row.label}</h3>
        <p className="quiet">
          {doc && <span>{day(doc.released_at)}</span>}{" "}
          {anchored ? <span className="is-bad">stored as government-anchored</span> : <span>attested-only</span>}
        </p>
      </div>
      <div className={`payroll-bar ${n > 0 ? "is-yes" : "is-no"}`} style={bar}>
        <span aria-hidden="true" />
        <strong>{value !== undefined ? jobs(value) : "Not yet"}</strong>
      </div>
      {value !== undefined && <Stamp is={n > 0 ? "yes" : "no"}>{n > 0 ? "YES" : "NO"}</Stamp>}
      <details>
        <summary>Source</summary>
        <dl className="facts">
          <dt>Status</dt>
          <dd>
            <Status tone={status.tone}>{status.text}</Status>
          </dd>
          <dt>Government hash</dt>
          <dd>none published</dd>
          {doc && (
            <>
              <dt>Released</dt>
              <dd>{utc(doc.released_at)}</dd>
              <dt>BLS release</dt>
              <dd>{doc.bls_release}</dd>
              <dt>Document</dt>
              <dd>
                <Ext href={doc.url}>ALFRED vintage {doc.vintage}</Ext>
              </dd>
              <dt>SHA-256</dt>
              <dd>
                <Hash value={doc.sha256} />
              </dd>
            </>
          )}
          {record && (
            <>
              <dt>Oracle</dt>
              <dd>
                <Ext href={ex.tx(record.propose_tx)}>
                  <Hash value={record.propose_tx} chars={8} />
                </Ext>
              </dd>
            </>
          )}
        </dl>
        {status.note && <p>{status.note}</p>}
        {voided.map((v) => (
          <p key={v.attempt}>
            Attempt {v.attempt}: {jobs(v.input.value)}, voided after a challenge
          </p>
        ))}
      </details>
    </article>
  );
}

/** The payroll versions, from the first deployment that holds them. */
export function Payrolls({ deployments, now }: { deployments: readonly Deployment[]; now: bigint }) {
  const deployment = deployments.find((d) => d.vintages.some((v) => v.series === PAYEMS.id)) ?? deployments[0];
  const rows = useMemo<Row[]>(
    () => payrollRows(deployment).map((r) => ({ ...r, value: r.records.at(-1)?.value ?? r.doc?.extraction.value })),
    [deployment],
  );
  const [chain, setChain] = useState<ChainView>({ state: "loading" });

  useEffect(() => {
    if (!deployment) return;
    let live = true;
    setChain({ state: "loading" });
    readPeriod(deployment, PAYEMS.id, PAYEMS_PERIOD).then(
      (p) => live && setChain({ state: "ok", records: p.vintages }),
      (e: Error) => live && setChain({ state: "error", error: e.message }),
    );
    return () => {
      live = false;
    };
  }, [deployment]);

  const values = rows.flatMap((r) => (r.value === undefined ? [] : [r.value]));
  const numbers = values.map(Number);
  const [first, last] = [values[0], values.at(-1)];
  const month = monthName(PAYEMS_PERIOD);

  return (
    <Fold id="payrolls" title="Jobs figures flip too" say={`Four versions of ${month}, attested-only`}>
      <div className="payrolls">
        <div>
          {first !== undefined && last !== undefined && (
            <p>
              The first report for {month} was {jobs(first)} jobs. The latest is {jobs(last)}. Did payrolls grow that month? It
              depends on the version.
            </p>
          )}
          <p className="also">
            Kalshi asked the same thing, and its rule named that month’s own report. It paid {kalshi.growth.result.toUpperCase()} on{" "}
            {kalshi.settled_on} the same day, after {Math.floor(Number(kalshi.growth.volume_contracts)).toLocaleString("en-US")}{" "}
            contracts. <Ext href={kalshi.growth.source_url}>Kalshi API record</Ext>
          </p>
          <p className="also">
            <a href={askLink(JOBS, PAYEMS_PERIOD)}>Ask the oracle about it</a>
          </p>
          <p className="notice">
            <strong>These versions are attested-only.</strong> BLS posts no hash of its releases, so nothing ties these documents
            to the government. The oracle takes them on the attestors’ signatures alone and stores them as{" "}
            <code>AttestedOnly</code>. The documents come from ALFRED, the St. Louis Fed’s archive of past data versions.
          </p>
          {chain.state === "error" && deployment && (
            <p className="read-failed">
              <Status tone="warn">Oracle read failed: {chain.error}</Status>
            </p>
          )}
        </div>
        <div>
          {rows.map((row) => (
            <PayrollLine
              key={row.label}
              row={row}
              low={Math.min(0, ...numbers)}
              high={Math.max(0, ...numbers)}
              deployment={deployment}
              now={now}
              chain={deployment ? { ...chain, records: chain.records?.filter((v) => v.input.label === row.label) } : undefined}
            />
          ))}
        </div>
      </div>
    </Fold>
  );
}
