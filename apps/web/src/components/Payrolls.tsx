import { useEffect, useMemo, useState } from "react";
import { readPeriod } from "../chain";
import { explorer } from "../config";
import { LABEL_NAMES, PAYEMS, PAYEMS_PERIOD, jobs, monthName, payrollRows, type Deployment, type PayrollRow } from "../data";
import { versionStatus, type ChainView } from "./VersionCard";
import { Badge, Ext, Hash, utc } from "./ui";

function PayrollCard({ row, deployment, chain, now }: { row: PayrollRow; deployment?: Deployment; chain?: ChainView; now: bigint }) {
  const ex = explorer(deployment);
  const { doc } = row;
  const record = row.records.at(-1);
  const live = chain?.records?.filter((v) => v.status.tag !== "Voided").at(-1);
  const voided = chain?.records?.filter((v) => v.status.tag === "Voided") ?? [];
  const value = live ? live.input.value.toString() : (record?.value ?? doc?.extraction.value);
  const status = versionStatus({ live, chain, recorded: Boolean(record), released: Boolean(doc || record), deployment, now });
  const anchored = live?.input.anchor.tier.tag === "GovAnchored";

  return (
    <article className="card version" aria-label={`${row.label} ${PAYEMS_PERIOD}`}>
      <header>
        <h3>
          {LABEL_NAMES[row.label] ?? row.label} <span className="muted">{row.label}</span>
        </h3>
        <Badge tone={status.tone}>{status.text}</Badge>
      </header>
      <p className="value">{value !== undefined ? jobs(value) : "—"}</p>
      <p>
        {anchored ? <Badge tone="bad">stored as government-anchored</Badge> : <Badge tone="warn">attested-only</Badge>}
      </p>
      {status.note && <p className="muted small">{status.note}</p>}
      <dl>
        {doc && (
          <>
            <dt>Released</dt>
            <dd>{utc(doc.released_at)}</dd>
            <dt>BLS release</dt>
            <dd>{doc.bls_release}</dd>
            <dt>Source</dt>
            <dd>
              <Ext href={doc.url}>ALFRED vintage {doc.vintage}</Ext>
            </dd>
            <dt>Document</dt>
            <dd>
              <Hash value={doc.sha256} />
            </dd>
          </>
        )}
        <dt>Government hash</dt>
        <dd>none published</dd>
        {record && (
          <>
            <dt>Oracle</dt>
            <dd>
              <Ext href={ex.tx(record.propose_tx)}>
                proposed, <Hash value={record.propose_tx} chars={6} />
              </Ext>
            </dd>
          </>
        )}
      </dl>
      {voided.map((v) => (
        <p key={v.attempt} className="muted small strike">
          attempt {v.attempt}: {jobs(v.input.value)} voided after a challenge
        </p>
      ))}
    </article>
  );
}

export function Payrolls({ deployment, now }: { deployment?: Deployment; now: bigint }) {
  const rows = useMemo(() => payrollRows(deployment), [deployment]);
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

  return (
    <section id="payrolls" aria-labelledby="payrolls-h">
      <h2 id="payrolls-h">Attested-only: {monthName(PAYEMS_PERIOD)} payrolls</h2>
      <p className="lede">
        The nonfarm payroll change for {monthName(PAYEMS_PERIOD)}, in thousands of jobs, as BLS first printed it and as it
        was revised. The documents are ALFRED vintages of PAYEMS (the Federal Reserve Bank of St. Louis's archive of past
        data versions).
      </p>
      <p className="warn small">
        BLS posts no hash of its releases, so nothing ties these documents to the government. The oracle accepts them on
        the attestors' signatures alone and stores them with tier <code>AttestedOnly</code>.
      </p>
      {chain.state === "error" && deployment && <p className="warn small">Oracle read failed: {chain.error}</p>}
      <div className="versions">
        {rows.map((row, i) => (
          <div className="version-slot" key={row.label}>
            {i > 0 && (
              <span className="arrow" aria-hidden="true">
                →
              </span>
            )}
            <PayrollCard
              row={row}
              deployment={deployment}
              now={now}
              chain={deployment ? { ...chain, records: chain.records?.filter((v) => v.input.label === row.label) } : undefined}
            />
          </div>
        ))}
      </div>
    </section>
  );
}
