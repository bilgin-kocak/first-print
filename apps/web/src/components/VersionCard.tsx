import { useState } from "react";
import type { PeriodState, Vintage } from "@first-print/bindings/oracle";
import type { Status } from "@first-print/core";
import { useAction } from "../action";
import { chainStatus, hex } from "../chain";
import { commerceTx, explorer } from "../config";
import { FIRST_POSTING, GDP, PRICES, type Deployment, type FixtureDoc, type VersionRow } from "../data";
import { LABEL_NAMES, day, scaled, until, utc } from "../format";
import type { Reading } from "../readings";
import { published } from "../revised-answers";
import { verifyInBrowser, type VerifyResult } from "../verify";
import { HashPrint } from "./HashPrint";
import { Button, Checks, Ext, Hash, Status as State, type Tone } from "./ui";

const STATUS_TONE: Record<Status, Tone> = { Final: "good", Proposed: "info", Disputed: "warn", Voided: "bad" };
/** "Final" beside a figure that BEA has since revised reads like a mistake. It is the record that can't change any more. */
const STATUS_TEXT: Record<Status, string> = { Final: "On record for good", Proposed: "Proposed", Disputed: "Disputed", Voided: "Voided after a challenge" };
const STATUS_NOTE: Partial<Record<Status, string>> = {
  Disputed: "Someone challenged it. Until that is decided, it settles nothing.",
  Voided: "The oracle holds no value for this version now.",
};

/** The oracle's records of one label, oldest first. */
export type Records = Reading<readonly Vintage[]>;

export const recordsOf = (period: Reading<PeriodState>, label: string): Records =>
  period.state === "ok" ? { state: "ok", value: period.value.vintages.filter((v) => v.input.label === label) } : period;

/** How one version stands, and how to say it. */
interface Standing {
  /** The oracle's record, unless every one was thrown out. */
  live?: Vintage;
  voided: readonly Vintage[];
  text: string;
  tone: Tone;
  note?: string;
}

/** What the oracle says about one label if it was read, else what the files show. */
export function standing(o: {
  chain?: Records;
  /** The deployment file has a record of it. */
  recorded: boolean;
  /** This build has its document or a record of it. */
  released: boolean;
  /** It came out before Commerce posted hashes. */
  early?: boolean;
  deployment?: Deployment;
  now: bigint;
}): Standing {
  const records = o.chain?.state === "ok" ? o.chain.value : [];
  const live = records.filter((v) => v.status.tag !== "Voided").at(-1);
  const voided = records.filter((v) => v.status.tag === "Voided");
  const say = (text: string, tone: Tone = "neutral", note?: string): Standing => ({ live, voided, text, tone, note });
  const stored = live ?? voided.at(-1);
  if (stored) {
    const s = chainStatus(stored, o.now);
    const left = Number(stored.finalizes_at - o.now);
    const open = s === "Proposed" ? `Open to challenge for another ${left > 120 ? until(left) : `${left} s`}.` : undefined;
    return say(STATUS_TEXT[s], STATUS_TONE[s], open ?? STATUS_NOTE[s]);
  }
  if (o.chain?.state === "loading") return say("Reading the oracle");
  if (o.chain?.state === "failed") return say(o.recorded ? "Recorded, oracle unreachable" : "Oracle unreachable", "warn");
  if (o.released) return say(o.deployment ? "Not on this oracle" : "No oracle in this build");
  if (o.early) return say("No Commerce hash");
  return say("No Commerce hash yet", "neutral", "No Commerce posting has been matched to this estimate, so the oracle holds no value for it.");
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
  chain?: Records;
  now: bigint;
}) {
  const [checked, setChecked] = useState<VerifyResult>();
  const { busy, failed, run } = useAction();
  const ex = explorer(deployment);
  const fx = row.fixture;
  const record = row.records.at(-1);
  const out = fx || record ? undefined : published(row.period, row.label);
  const early = out !== undefined && out.on < FIRST_POSTING;
  const status = standing({ chain, recorded: Boolean(record), released: Boolean(fx || record), early, deployment, now });
  const { live, voided } = status;
  // The oracle can have a version that came after this build. Then all that the card knows is what the oracle stores.
  const stored = live?.input;
  const anchor = stored?.anchor.tier.tag === "GovAnchored" ? stored.anchor : undefined;
  const thrownOut = !live && voided.length > 0;
  const value = stored?.value ?? (thrownOut ? undefined : record?.value) ?? fx?.extraction.value;
  const releasedAt = fx?.extraction.released_at ?? record?.released_at ?? stored?.released_at;
  const docHash = fx?.sha256 ?? record?.doc_sha256 ?? (stored && hex(stored.doc_sha256));
  const commerce = fx?.posting?.tx_hash ?? record?.commerce_tx ?? (anchor && hex(anchor.tx_hash));
  const known = Boolean(fx || record || live);
  const unread = chain !== undefined && chain.state !== "ok";
  /** Nothing on the oracle but BEA's figure is out, and that sentence says it all. */
  const awaited = out !== undefined && !live && !thrownOut && !unread;

  const verify = (doc: FixtureDoc) =>
    run(async () => {
      setChecked(undefined);
      setChecked(await verifyInBrowser(doc));
    }, "Not verified: the PDF couldn’t be read. Try again.");

  return (
    <article className={`version ${known ? "" : "pending"}`} aria-label={`${row.label} ${row.period}`}>
      <header>
        <h3>{LABEL_NAMES[row.label] ?? row.label}</h3>
        <p className="version-value">{value !== undefined ? `${scaled(value, GDP.scale)}%` : early || thrownOut ? "No record" : "Not yet"}</p>
        <p className="version-state">
          <State tone={status.tone}>{status.text}</State>
          {releasedAt !== undefined && <span>{day(releasedAt)}</span>}
        </p>
      </header>

      <div className="version-proof">
        <HashPrint
          memo={checked?.memo ?? (fx ? fx.posting?.memo_hex : anchor && docHash)}
          file={fx?.posting ? (checked?.memo ? checked.fileHash : undefined) : fx?.sha256}
          size={184}
        />
        {fx?.posting && (
          <Button className="button button-line" off={busy} onClick={() => void verify(fx)}>
            {busy ? "Verifying…" : checked || failed ? "Verify again" : "Verify in your browser"}
          </Button>
        )}
        {fx && !fx.posting && <p className="quiet">Released before Commerce began posting hashes. This is the file’s own pattern.</p>}
        {out && !live && (
          <p className="quiet">
            BEA published {out.figure}% on {day(out.on)}
            {early
              ? ", before Commerce began posting hashes. There is none to check it against, so it isn’t on the oracle."
              : awaited
                ? ". The oracle holds no value until Commerce posts the hash of that release."
                : "."}
          </p>
        )}
        {status.note && !awaited && <p className="quiet">{status.note}</p>}
        {live && !fx && (
          <p className="quiet">
            This page has no copy of the document.{" "}
            {anchor && (
              <>
                To check it yourself, run <code>pnpm fp verify {new Date(Number(anchor.posted_at) * 1000).toISOString().slice(0, 10)}</code> in
                the repo.
              </>
            )}
          </p>
        )}
        <div role="status">
          {failed && !busy && <p className="version-result is-bad">{failed}</p>}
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
              <Ext href={commerceTx(commerce)}>{fx?.posting ? utc(fx.posting.posted_at) : anchor ? utc(anchor.posted_at) : "on mainnet"}</Ext>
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
        {anchor && hex(anchor.tx_hash) !== commerce && (
          <>
            <dt>Anchor</dt>
            <dd className="is-bad">
              stored anchor <Hash value={hex(anchor.tx_hash)} /> differs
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
