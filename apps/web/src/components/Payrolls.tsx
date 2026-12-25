import { useMemo, type CSSProperties } from "react";
import kalshi from "../../../../fixtures/markets/jobs-june-2025.json";
import { readPeriod } from "../chain";
import { explorer } from "../config";
import { PAYEMS, PAYEMS_PERIOD, type Deployment } from "../data";
import { JOBS } from "../figures";
import { day, jobs, labelName, monthName, utc } from "../format";
import { askLink } from "../links";
import { askablePeriods, yesNo } from "../question";
import { useReadings } from "../readings";
import {
  nextFinal,
  payrollRows,
  recordsOf,
  standing,
  type PayrollRow,
  type Records,
} from "../versions";
import { Ext, Fact, Fold, Hash, Stamp, Status, Unread } from "./ui";

function PayrollLine({
  row,
  low,
  high,
  deployment,
  chain,
  now,
}: {
  row: PayrollRow;
  low: number;
  high: number;
  deployment?: Deployment;
  chain?: Records;
  now: bigint;
}) {
  const { doc } = row;
  const record = row.records.at(-1);
  const status = standing({ chain, record, doc, deployment, now });
  const { value } = status;
  const anchored = status.live?.input.anchor.tier.tag === "GovAnchored";
  const n = Number(value ?? 0);
  const span = high - low;
  const bar = { "--zero": -low / span, "--size": Math.abs(n) / span } as CSSProperties;

  return (
    <article
      className="payroll"
      aria-label={`${labelName(row.label)}, ${monthName(PAYEMS_PERIOD)}`}
    >
      <div>
        <h3>{labelName(row.label)}</h3>
        <p className="quiet">
          {doc && <span>{day(doc.released_at)}</span>}{" "}
          {anchored ? (
            <span className="is-bad">stored as government-anchored</span>
          ) : (
            <span>attested-only</span>
          )}
        </p>
      </div>
      <div className={`payroll-bar ${n > 0 ? "is-yes" : "is-no"}`} style={bar}>
        <span aria-hidden="true" />
        <strong>
          {value !== undefined ? jobs(value) : status.thrownOut ? "No record" : "Not yet"}
        </strong>
      </div>
      {value !== undefined && <Stamp is={yesNo(n > 0)} />}
      <details>
        <summary>Source</summary>
        <dl className="facts">
          <Fact name="Status">
            <Status tone={status.tone}>{status.text}</Status>
          </Fact>
          <Fact name="Government hash">none published</Fact>
          {doc && (
            <>
              <Fact name="Released">{utc(doc.released_at)}</Fact>
              <Fact name="BLS release">{doc.bls_release}</Fact>
              <Fact name="Document">
                <Ext href={doc.url}>ALFRED vintage {doc.vintage}</Ext>
              </Fact>
              <Fact name="SHA-256">
                <Hash value={doc.sha256} />
              </Fact>
            </>
          )}
          {record && (
            <Fact name="Oracle">
              <Ext href={explorer(deployment).tx(record.propose_tx)}>
                <Hash value={record.propose_tx} chars={8} />
              </Ext>
            </Fact>
          )}
        </dl>
        {status.note && <p>{status.note}</p>}
        {status.voided.map((v) => (
          <p key={v.attempt}>
            Attempt {v.attempt}: {jobs(v.input.value)}, voided after a challenge
          </p>
        ))}
      </details>
    </article>
  );
}

/** The payroll versions, from the first deployment that holds them. */
export function Payrolls({
  deployments,
  now,
}: {
  deployments: readonly Deployment[];
  now: bigint;
}) {
  const deployment =
    deployments.find((d) => d.vintages.some((v) => v.series === PAYEMS.id)) ?? deployments[0];
  const rows = useMemo(() => payrollRows(deployment), [deployment]);
  const calls = useMemo(
    () => deployment && { [PAYEMS_PERIOD]: () => readPeriod(deployment, PAYEMS.id, PAYEMS_PERIOD) },
    [deployment],
  );
  const read = useReadings(calls, nextFinal)(PAYEMS_PERIOD);
  // The question box above asks the first deployment.
  const askable = deployments[0] && askablePeriods(deployments[0], PAYEMS).includes(PAYEMS_PERIOD);

  const values = rows.flatMap((r) => r.records.at(-1)?.value ?? r.doc?.extraction.value ?? []);
  const numbers = values.map(Number);
  const [first, last] = [values[0], values.at(-1)];
  const month = monthName(PAYEMS_PERIOD);

  return (
    <Fold
      id="payrolls"
      title="Jobs figures flip too"
      say={`Four versions of ${month}, attested-only`}
    >
      <div className="payrolls">
        <div>
          {first !== undefined && last !== undefined && (
            <p>
              The first report for {month} was {jobs(first)} jobs. The latest is {jobs(last)}. Did
              payrolls grow that month? It depends on the version.
            </p>
          )}
          <p className="also">
            Kalshi asked the same thing, and its rule named that month’s own report. It paid{" "}
            {kalshi.growth.result.toUpperCase()} on {kalshi.settled_on} the same day, after{" "}
            {Math.floor(Number(kalshi.growth.volume_contracts)).toLocaleString("en-US")} contracts.{" "}
            <Ext href={kalshi.growth.source_url}>Kalshi API record</Ext>
          </p>
          {askable && (
            <p className="also">
              <a href={askLink(JOBS, PAYEMS_PERIOD)}>Ask the oracle about it</a>
            </p>
          )}
          <p className="notice">
            <strong>These versions are attested-only.</strong> BLS posts no hash of its releases, so
            nothing ties these documents to the government. The oracle takes them on the attestors’
            signatures alone and stores them as <code>AttestedOnly</code>. The documents come from
            ALFRED, the St. Louis Fed’s archive of past data versions.
          </p>
          {read.state === "failed" && <Unread what="The oracle" why={read.why} />}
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
              chain={deployment && recordsOf(read, row.label)}
            />
          ))}
        </div>
      </div>
    </Fold>
  );
}
