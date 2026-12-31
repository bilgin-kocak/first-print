import { useState } from "react";
import type { Outcome } from "@first-print/chain/records";
import { useAction } from "../action";
import { REPO_URL, commerceTx, explorer } from "../config";
import { GDP, PRICES, type Deployment, type FixtureDoc } from "../data";
import { day, labelName, oneLine, periodName, scaled, utc } from "../format";
import { holds, yesNo, type Line } from "../question";
import { verifyInBrowser, type VerifyResult } from "../verify";
import { versionFacts, type Records, type VersionRow } from "../versions";
import { HashPrint } from "./HashPrint";
import { Button, Checks, Ext, Fact, Hash, Stamp, Status } from "./ui";

/**
 * A check that couldn't finish, for example with Horizon out of reach, is neither a match nor a
 * mismatch.
 */
function verdictText(r: VerifyResult): string {
  if (r.ok) return "Matches the Commerce Department’s posting";
  return r.memo
    ? "Doesn’t match the Commerce Department’s posting"
    : "Not verified: the check couldn’t finish";
}

export function VersionCard({
  row,
  deployment,
  chain,
  now,
  asks,
  market,
}: {
  row: VersionRow;
  deployment?: Deployment;
  chain?: Records;
  now: bigint;
  /** The question that the card answers. */
  asks?: Line;
  /** A test market that asked it of this version, and how it settled. */
  market?: { outcome: Outcome; href?: string };
}) {
  const [checked, setChecked] = useState<VerifyResult>();
  const [open, setOpen] = useState(false);
  const { busy, failed, run } = useAction();
  const { fixture } = row;
  const facts = versionFacts(row, { deployment, chain, now });
  const { status, record, out, releasedAt, docHash, postingTx, postedAt, anchor, otherAnchor } =
    facts;
  const on = releasedAt ?? out?.on;

  const verify = (doc: FixtureDoc) =>
    run(async () => {
      setChecked(undefined);
      setChecked(await verifyInBrowser(doc));
    }, "Not verified: the PDF couldn’t be read. Try again.");

  return (
    <article
      className={`version ${facts.known ? "" : "pending"}`}
      aria-label={`${labelName(row.label)}, ${periodName(row.period)}`}
    >
      <header>
        <h3>{labelName(row.label)}</h3>
        <p className="version-day">
          {on === undefined
            ? "\u00a0"
            : `${row.label === GDP.labels[0] ? "The first print, " : ""}${oneLine(day(on))}`}
        </p>
        <p className="version-value">
          {status.value !== undefined
            ? `${scaled(status.value, GDP.scale)}%`
            : facts.early || status.thrownOut
              ? "No record"
              : "Not yet"}
        </p>
        <p className="version-state">
          {asks && facts.answer !== undefined && (
            <Stamp is={yesNo(holds(facts.answer, asks.cmp, BigInt(asks.threshold)))} />
          )}
          <Status tone={status.tone}>{status.text}</Status>
        </p>
      </header>

      <div className="version-proof">
        <HashPrint
          memo={checked?.memo ?? facts.memo}
          file={fixture?.posting ? (checked?.memo ? checked.fileHash : undefined) : fixture?.sha256}
          size={184}
        />
        {fixture?.posting && (
          <Button className="button button-line" off={busy} onClick={() => void verify(fixture)}>
            {busy ? "Verifying…" : checked || failed ? "Verify again" : "Verify in your browser"}
          </Button>
        )}
        {fixture && !fixture.posting && (
          <p className="quiet">
            Released before the Commerce Department began posting hashes. This is the file’s own
            pattern.
          </p>
        )}
        {out && !status.live && (
          <p className="quiet">
            BEA published {out.figure}% on {day(out.on)}
            {facts.early
              ? ", before the Commerce Department began posting hashes. There is none to check it against, so it isn’t on the oracle."
              : facts.awaited
                ? ". The oracle has no value for it, because the Commerce Department hasn’t posted the hash. "
                : "."}
            {facts.awaited && <a href="#limits">What if none comes?</a>}
          </p>
        )}
        {status.note && !facts.awaited && <p className="quiet">{status.note}</p>}
        {status.live && !fixture && (
          <p className="quiet">
            This page has no copy of the document.{" "}
            {anchor && (
              <>
                To check it yourself, run{" "}
                <code>
                  pnpm fp verify{" "}
                  {new Date(Number(anchor.posted_at) * 1000).toISOString().slice(0, 10)}
                </code>{" "}
                in the repo.
              </>
            )}
          </p>
        )}
        <div role="status">
          {failed && !busy && <p className="version-result is-bad">{failed}</p>}
          {checked && (
            <>
              <p className={`version-result ${checked.ok ? "" : "is-bad"}`}>
                {verdictText(checked)}
              </p>
              <Checks checks={checked.checks} />
            </>
          )}
        </div>
      </div>

      {(fixture ?? status.live) && (
        <button
          type="button"
          className="copy facts-more"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? "Hide the details" : "Report, hash and transactions"}
        </button>
      )}
      <dl className={`facts ${open ? "is-open" : ""}`}>
        <Fact name="Released">{releasedAt !== undefined && utc(releasedAt)}</Fact>
        <Fact name="Document">
          {fixture?.extraction.bea_release && (
            <>
              <Ext href={fixture.url}>{fixture.extraction.bea_release}</Ext>, or{" "}
              <Ext href={`${REPO_URL}/blob/main/fixtures/bea/${fixture.file}`}>our copy</Ext> when
              BEA’s server doesn’t find it
            </>
          )}
        </Fact>
        <Fact name="PCE prices">
          {fixture?.prices?.ok &&
            fixture.prices.value !== undefined &&
            `${scaled(fixture.prices.value, PRICES.scale)}%, in the same document`}
        </Fact>
        <Fact name="SHA-256">{docHash && <Hash value={docHash} />}</Fact>
        <Fact name="Posted">
          {postingTx && (
            <Ext href={commerceTx(postingTx)}>
              {postedAt === undefined ? "on mainnet" : utc(postedAt)}
            </Ext>
          )}
        </Fact>
        <Fact name="Oracle">
          {record && (
            <Ext href={explorer(deployment).tx(record.propose_tx)}>
              <Hash value={record.propose_tx} chars={8} />
            </Ext>
          )}
        </Fact>
        <Fact name="Test market">
          {market && <Ext href={market.href}>settled {market.outcome}</Ext>}
        </Fact>
        {otherAnchor && (
          <Fact name="Anchor" bad>
            stored anchor <Hash value={otherAnchor} /> differs
          </Fact>
        )}
      </dl>
      {status.voided.map((v) => (
        <p key={v.attempt} className="quiet">
          Attempt {v.attempt}: {scaled(v.input.value, GDP.scale)}%, voided after a challenge
        </p>
      ))}
    </article>
  );
}
