import { useState } from "react";
import type { Vintage } from "@first-print/bindings/oracle";
import type { Status } from "@first-print/core";
import { chainStatus, hex } from "../chain";
import { commerceTx, explorer } from "../config";
import { GDP, LABEL_NAMES, PRICES, published, scaled, type Deployment, type VersionRow } from "../data";
import { verifyInBrowser, type VerifyResult } from "../verify";
import { HashPrint } from "./HashPrint";
import { Checks, Ext, Hash, Status as State, day, utc, type Tone } from "./ui";

const STATUS_TONE: Record<Status, Tone> = { Final: "good", Proposed: "info", Disputed: "warn", Voided: "bad" };
/** "Final" beside a figure that BEA has since revised reads like a mistake. It is the record that can't change any more. */
const STATUS_TEXT: Record<Status, string> = { Final: "On record for good", Proposed: "Proposed", Disputed: "Disputed", Voided: "Voided" };

export interface ChainView {
  state: "loading" | "ok" | "error";
  /** Records for this label, oldest first. */
  records?: Vintage[];
  error?: string;
}

export interface VersionStatus {
  text: string;
  tone: Tone;
  note?: string;
}

/** What a version card says about one label: the oracle's status if it was read, else what the files show. */
export function versionStatus(o: {
  live?: Vintage;
  chain?: ChainView;
  recorded: boolean;
  released: boolean;
  deployment?: Deployment;
  now: bigint;
}): VersionStatus {
  if (o.live) {
    const s = chainStatus(o.live, o.now);
    const left = o.live.finalizes_at - o.now;
    return {
      text: STATUS_TEXT[s],
      tone: STATUS_TONE[s],
      ...(s === "Proposed" && left > 0n ? { note: `Open to challenge for another ${left} s.` } : {}),
    };
  }
  if (o.chain?.state === "loading" && o.recorded) return { text: "Reading the oracle", tone: "neutral" };
  if (o.chain?.state === "error" && o.recorded) return { text: "Recorded, oracle unreachable", tone: "warn" };
  if (o.recorded) return { text: "Recorded", tone: "neutral" };
  if (o.released) return { text: o.deployment ? "Not on this oracle" : "No oracle in this build", tone: "neutral" };
  return {
    text: "No Commerce hash yet",
    tone: "neutral",
    note: "No Commerce posting has been matched to this estimate, so the oracle holds no value for it.",
  };
}

/** A check that couldn't finish, for example with Horizon out of reach, is neither a match nor a mismatch. */
function verdictText(r: VerifyResult): string {
  if (r.ok) return "Matches the Commerce Department’s posting";
  return r.memo ? "Doesn’t match the Commerce Department’s posting" : "Not verified: the check couldn’t finish";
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

  const status = versionStatus({ live, chain, recorded: Boolean(record), released, deployment, now });
  const out = released ? undefined : published(row.period, row.label);

  async function verify() {
    if (!fx) return;
    setResult("running");
    try {
      setResult(await verifyInBrowser(fx));
    } catch (e) {
      setResult({ error: (e as Error).message });
    }
  }

  const checked = result && result !== "running" && "checks" in result ? result : undefined;
  return (
    <article className={`version ${released ? "" : "pending"}`} aria-label={`${row.label} ${row.period}`}>
      <header>
        <h3>{LABEL_NAMES[row.label] ?? row.label}</h3>
        <p className="version-value">{value !== undefined ? `${scaled(value, GDP.scale)}%` : "Not yet"}</p>
        <p className="version-state">
          <State tone={status.tone}>{status.text}</State>
          {releasedAt !== undefined && <span>{day(releasedAt)}</span>}
        </p>
      </header>

      <div className="version-proof">
        <HashPrint memo={checked?.memo ?? fx?.posting?.memo_hex} file={fx?.posting ? (checked?.memo ? checked.fileHash : undefined) : fx?.sha256} size={184} />
        {fx?.posting && (
          <button type="button" className="button button-line" onClick={() => void verify()} disabled={result === "running"}>
            {result === "running" ? "Verifying…" : result ? "Verify again" : "Verify in your browser"}
          </button>
        )}
        {fx && !fx.posting && <p className="quiet">Released before Commerce began posting hashes. This is the file’s own pattern.</p>}
        {out ? (
          <p className="quiet">
            BEA published {out.figure}% on {day(out.on)}. The oracle holds no value until Commerce posts the hash of that release.
          </p>
        ) : (
          status.note && <p className="quiet">{status.note}</p>
        )}
        <div role="status">
          {result && result !== "running" && "error" in result && <p className="version-result is-bad">Not verified: {result.error}</p>}
          {checked && (
            <>
              <p className={`version-result ${checked.ok ? "is-good" : "is-bad"}`}>{verdictText(checked)}</p>
              <Checks checks={checked.checks} />
            </>
          )}
        </div>
      </div>

      <dl className="facts">
        {releasedAt !== undefined && (
          <>
            <dt>Released</dt>
            <dd>{utc(releasedAt)}</dd>
          </>
        )}
        {fx?.extraction.bea_release && (
          <>
            <dt>Document</dt>
            <dd>
              <Ext href={fx.url}>{fx.extraction.bea_release}</Ext>
            </dd>
          </>
        )}
        {fx?.prices?.ok && fx.prices.value !== undefined && (
          <>
            <dt>PCE prices</dt>
            <dd>{scaled(fx.prices.value, PRICES.scale)}%, in the same document</dd>
          </>
        )}
        {docHash && (
          <>
            <dt>SHA-256</dt>
            <dd>
              <Hash value={docHash} />
            </dd>
          </>
        )}
        {commerce && (
          <>
            <dt>Posted</dt>
            <dd>
              <Ext href={commerceTx(commerce)}>{fx?.posting ? utc(fx.posting.posted_at) : "on mainnet"}</Ext>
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
        {live && live.input.anchor.tier.tag === "GovAnchored" && hex(live.input.anchor.tx_hash) !== commerce && (
          <>
            <dt>Anchor</dt>
            <dd className="is-bad">
              stored anchor <Hash value={hex(live.input.anchor.tx_hash)} /> differs
            </dd>
          </>
        )}
      </dl>
      {voided.map((v) => (
        <p key={v.attempt} className="quiet">
          Attempt {v.attempt}: {scaled(v.input.value, GDP.scale)}%, voided after a challenge
        </p>
      ))}
    </article>
  );
}
