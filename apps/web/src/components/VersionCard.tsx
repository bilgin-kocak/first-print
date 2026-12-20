import { useState } from "react";
import type { Vintage } from "@first-print/bindings/oracle";
import type { Status } from "@first-print/core";
import { chainStatus, hex } from "../chain";
import { commerceTx, explorer } from "../config";
import { GDP, LABEL_NAMES, scaled, type Deployment, type VersionRow } from "../data";
import { verifyInBrowser, type VerifyResult } from "../verify";
import { Badge, Checks, Ext, Hash, utc, type Tone } from "./ui";

const STATUS_TONE: Record<Status, Tone> = { Final: "good", Proposed: "info", Disputed: "warn", Voided: "bad" };

export interface ChainView {
  state: "loading" | "ok" | "error";
  /** Records for this label, oldest first. */
  records?: Vintage[];
  error?: string;
}

export function VersionCard({
  row,
  deployment,
  chain,
  now,
}: {
  row: VersionRow;
  deployment?: Deployment;
  chain?: ChainView;
  now: bigint;
}) {
  const [result, setResult] = useState<VerifyResult | "running" | { error: string }>();
  const ex = explorer(deployment);
  const fx = row.fixture;
  const record = row.records.at(-1);
  const live = chain?.records?.filter((v) => v.status.tag !== "Voided").at(-1);
  const voided = chain?.records?.filter((v) => v.status.tag === "Voided") ?? [];
  const value = live ? live.input.value.toString() : (record?.value ?? fx?.extraction.value);
  const releasedAt = fx?.extraction.released_at ?? (record ? record.released_at : undefined);
  const docHash = fx?.sha256 ?? record?.doc_sha256;
  const commerce = fx?.posting?.tx_hash ?? record?.commerce_tx;
  const released = Boolean(fx || record);

  let status: { text: string; tone: Tone; note?: string };
  if (live) {
    const s = chainStatus(live, now);
    const left = live.finalizes_at - now;
    status = {
      text: s,
      tone: STATUS_TONE[s],
      ...(s === "Proposed" && left > 0n ? { note: `challenge window closes in ${left} s` } : {}),
    };
  } else if (chain?.state === "loading" && record) status = { text: "reading oracle…", tone: "neutral" };
  else if (chain?.state === "error" && record) status = { text: "recorded (oracle unreachable)", tone: "warn" };
  else if (record) status = { text: "recorded", tone: "neutral" };
  else if (released) status = { text: deployment ? "not on this oracle" : "no oracle selected", tone: "neutral" };
  else status = { text: "not released yet", tone: "neutral" };

  async function verify() {
    if (!fx) return;
    setResult("running");
    try {
      setResult(await verifyInBrowser(fx));
    } catch (e) {
      setResult({ error: (e as Error).message });
    }
  }

  return (
    <article className={`card version ${released ? "" : "pending"}`} aria-label={`${row.label} ${row.period}`}>
      <header>
        <h3>
          {LABEL_NAMES[row.label] ?? row.label} <span className="muted">{row.label}</span>
        </h3>
        <Badge tone={status.tone}>{status.text}</Badge>
      </header>
      <p className="value">{value !== undefined ? `${scaled(value, GDP.scale)}%` : "—"}</p>
      {status.note && <p className="muted small">{status.note}</p>}
      <dl>
        {releasedAt !== undefined && (
          <>
            <dt>Released</dt>
            <dd>{utc(releasedAt)}</dd>
          </>
        )}
        {fx?.extraction.bea_release && (
          <>
            <dt>BEA release</dt>
            <dd>
              <Ext href={fx.url}>{fx.extraction.bea_release}</Ext>
            </dd>
          </>
        )}
        {docHash && (
          <>
            <dt>Document</dt>
            <dd>
              <Hash value={docHash} />
            </dd>
          </>
        )}
        {commerce && (
          <>
            <dt>Commerce</dt>
            <dd>
              <Ext href={commerceTx(commerce)}>posted {fx?.posting ? utc(fx.posting.posted_at) : "on mainnet"}</Ext>
            </dd>
          </>
        )}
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
        {live && live.input.anchor.tier.tag === "GovAnchored" && hex(live.input.anchor.tx_hash) !== commerce && (
          <>
            <dt>Anchor</dt>
            <dd className="bad">
              stored anchor <Hash value={hex(live.input.anchor.tx_hash)} /> differs
            </dd>
          </>
        )}
      </dl>
      {voided.map((v) => (
        <p key={v.attempt} className="muted small strike">
          attempt {v.attempt}: {scaled(v.input.value, GDP.scale)}% voided after a challenge
        </p>
      ))}
      {fx?.posting && (
        <div className="verify">
          <button type="button" onClick={verify} disabled={result === "running"}>
            {result === "running" ? "Verifying…" : "Verify in your browser"}
          </button>
          {result && result !== "running" && "error" in result && <p className="bad small">{result.error}</p>}
          {result && result !== "running" && "checks" in result && (
            <>
              <p className={result.ok ? "good" : "bad"}>
                {result.ok ? "Matches the Commerce Department's posting" : "Does not match"}
              </p>
              <Checks checks={result.checks} />
            </>
          )}
        </div>
      )}
      {fx && !fx.posting && <p className="muted small">Released before Commerce began posting hashes (Aug 2025).</p>}
    </article>
  );
}
