import { useEffect, useState, type DragEvent } from "react";
import type { OfficialPosting } from "@first-print/core";
import { commerceTx } from "../config";
import { FIXTURES, POSTINGS, periodName } from "../data";
import { latestPostings } from "../horizon";
import { REFUSED, checkDocument, flipOneByte, type TamperResult } from "../tamper";
import { Badge, Ext, Hash, utc } from "./ui";

const SAMPLE = FIXTURES.find((f) => f.file === "gdp3q26-2nd.pdf") ?? FIXTURES.at(-1);
const MISMATCH = REFUSED[0];

/** The server's date for a refused file, when it is later than the posting. */
function replacedAfter(m: NonNullable<TamperResult["mismatch"]>): string | undefined {
  const at = Date.parse(m.doc.http?.last_modified ?? "");
  return at > Date.parse(m.posted_at) ? utc(new Date(at).toISOString()) : undefined;
}

export function TamperPanel() {
  const [latest, setLatest] = useState<OfficialPosting[]>([]);
  const [horizonNote, setHorizonNote] = useState("and the latest ones, still loading from Horizon");
  const [results, setResults] = useState<TamperResult[]>([]);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);

  useEffect(() => {
    const ctl = new AbortController();
    latestPostings(undefined, ctl.signal).then(
      (p) => {
        setLatest(p);
        const fresh = p.filter((x) => !POSTINGS.some((c) => c.tx_hash === x.tx_hash)).length;
        setHorizonNote(
          fresh === 0
            ? "and Horizon shows nothing newer right now"
            : `plus ${fresh} newer posting${fresh === 1 ? "" : "s"} read from Horizon just now`,
        );
      },
      (e: Error) => !ctl.signal.aborted && setHorizonNote(`Horizon unreachable (${e.message}); comparing with the committed list only`),
    );
    return () => ctl.abort();
  }, []);

  async function check(name: string, bytes: ArrayBuffer | Uint8Array) {
    setBusy(true);
    try {
      const r = await checkDocument(name, bytes, latest);
      setResults((rs) => [r, ...rs].slice(0, 5));
    } finally {
      setBusy(false);
    }
  }

  async function onFiles(files: FileList | null) {
    for (const f of Array.from(files ?? [])) await check(f.name, await f.arrayBuffer());
  }

  async function sample(file: string, edit = false) {
    const bytes = new Uint8Array(await (await fetch(`pdf/${file}`)).arrayBuffer());
    await check(edit ? `${file}, one byte changed` : file, edit ? flipOneByte(bytes) : bytes);
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setOver(false);
    void onFiles(e.dataTransfer.files);
  }

  return (
    <section id="tamper" aria-labelledby="tamper-h">
      <h2 id="tamper-h">Tamper panel</h2>
      <p className="lede">
        Drop in any PDF. Your browser hashes it and looks for that hash among the Commerce Department's memos: the{" "}
        {POSTINGS.length} committed postings, {horizonNote}. A single changed byte is enough to fail. The file never
        leaves your machine.
      </p>
      <label
        className={`drop ${over ? "over" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
      >
        <input type="file" accept="application/pdf,.pdf" multiple onChange={(e) => void onFiles(e.target.files)} />
        <span>{busy ? "Hashing…" : "Drop a PDF here or click to choose one"}</span>
      </label>
      {SAMPLE && (
        <p className="row">
          <button type="button" onClick={() => void sample(SAMPLE.file)} disabled={busy}>
            Try BEA's {SAMPLE.file}
          </button>
          <button type="button" onClick={() => void sample(SAMPLE.file, true)} disabled={busy}>
            Try it with one byte changed
          </button>
          {MISMATCH && (
            <button type="button" onClick={() => void sample(MISMATCH.file)} disabled={busy}>
              Try the BEA file that doesn't match: {MISMATCH.file}
            </button>
          )}
        </p>
      )}
      <ul className="results">
        {results.map((r, i) => (
          <li key={`${r.sha256}-${i}`} className={r.match ? "good" : "bad"}>
            <div>
              <strong>{r.name}</strong> <span className="muted small">{r.size.toLocaleString("en-US")} bytes</span>
            </div>
            <div>
              sha256 <Hash value={r.sha256} chars={16} />
            </div>
            {r.match ? (
              <div>
                <Badge tone="good">matches</Badge> the memo of the Commerce posting of {utc(r.match.posted_at)}{" "}
                <Ext href={commerceTx(r.match.tx_hash)}>
                  <Hash value={r.match.tx_hash} chars={8} />
                </Ext>
                {r.match.doc?.extraction.label && r.match.doc.extraction.period && (
                  <span className="muted">
                    {" "}
                    ({r.match.doc.extraction.label} {periodName(r.match.doc.extraction.period)})
                  </span>
                )}
              </div>
            ) : (
              <div>
                <Badge tone="bad">no match</Badge> compared with {r.compared} Commerce memos: the oracle's pipeline would refuse
                to attest this file
              </div>
            )}
            {r.mismatch && (
              <div className="mismatch">
                <p>
                  Nobody edited this one here: it is the file <Ext href={r.mismatch.doc.url}>bea.gov served</Ext> on{" "}
                  {r.mismatch.doc.retrieved_at.slice(0, 10)} for its {r.mismatch.doc.extraction.label?.toLowerCase()} estimate of{" "}
                  {r.mismatch.doc.extraction.period && periodName(r.mismatch.doc.extraction.period)}. Commerce posted a different hash
                  for that release on {utc(r.mismatch.posted_at)}.
                  {replacedAfter(r.mismatch) && ` BEA's server dates this copy ${replacedAfter(r.mismatch)}, after the posting.`}
                </p>
                <dl>
                  <dt>File</dt>
                  <dd>
                    <code>{r.sha256}</code>
                  </dd>
                  <dt>Memo</dt>
                  <dd>
                    <code>{r.mismatch.memo_hex}</code>{" "}
                    <span className="nowrap">
                      <Ext href={commerceTx(r.mismatch.tx_hash)}>posting</Ext>
                    </span>
                  </dd>
                </dl>
                <p>So First Print refuses it, although the file comes from the official site and its headline reads normally.</p>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
