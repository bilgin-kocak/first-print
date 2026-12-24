import { useEffect, useState, type DragEvent } from "react";
import type { OfficialPosting } from "@first-print/core";
import { commerceTx } from "../config";
import { FIXTURES, LABEL_NAMES, POSTINGS, periodName } from "../data";
import { latestPostings } from "../horizon";
import { REFUSED, checkDocument, flipOneByte, type TamperResult } from "../tamper";
import { HashPrint } from "./HashPrint";
import { Ext, Hash, Status, day, utc } from "./ui";

const SAMPLE = FIXTURES.find((f) => f.file === "gdp3q26-2nd.pdf") ?? FIXTURES.at(-1);
const MISMATCH = REFUSED[0];

/** The server's date for a refused file, when it is later than the posting. */
function replacedAfter(m: NonNullable<TamperResult["mismatch"]>): string | undefined {
  const at = Date.parse(m.doc.http?.last_modified ?? "");
  return at > Date.parse(m.posted_at) ? utc(new Date(at).toISOString()) : undefined;
}

/** One try, and the memo its file should have had, when the visitor picked a sample. */
interface Try {
  result: TamperResult;
  expected?: string;
}

/** The posting behind the sample, which the panel shows before anyone tries a file. */
const POSTED = SAMPLE?.posting;

function Verdict({ r }: { r: TamperResult }) {
  if (r.match) {
    return (
      <p>
        <Status tone="good">Matches</Status> the memo Commerce posted on{" "}
        <Ext href={commerceTx(r.match.tx_hash)}>{utc(r.match.posted_at)}</Ext>
        {r.match.doc?.extraction.label && r.match.doc.extraction.period && (
          <span>
            , BEA’s {LABEL_NAMES[r.match.doc.extraction.label]?.toLowerCase()} for {periodName(r.match.doc.extraction.period)}
          </span>
        )}
      </p>
    );
  }
  return (
    <p>
      <Status tone="bad">No match</Status> among {r.compared} Commerce memos, so First Print’s pipeline refuses to attest this
      file
    </p>
  );
}

function Mismatch({ m }: { m: NonNullable<TamperResult["mismatch"]> }) {
  const later = replacedAfter(m);
  return (
    <p>
      Nobody edited this one here. It is the file <Ext href={m.doc.url}>bea.gov served</Ext> on {day(m.doc.retrieved_at)} for its{" "}
      {m.doc.extraction.label?.toLowerCase()} estimate of {m.doc.extraction.period && periodName(m.doc.extraction.period)}. Commerce
      posted a different hash for that release on {utc(m.posted_at)}.{later && ` BEA’s server dates this copy ${later}, after the posting.`}
    </p>
  );
}

export function TamperPanel() {
  const [latest, setLatest] = useState<OfficialPosting[]>([]);
  const [horizonNote, setHorizonNote] = useState("and the latest ones, still loading from Horizon");
  const [tries, setTries] = useState<Try[]>([]);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [failed, setFailed] = useState<string>();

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
      (e: Error) => !ctl.signal.aborted && setHorizonNote(`and Horizon can’t be reached (${e.message}), so only those count here`),
    );
    return () => ctl.abort();
  }, []);

  async function check(name: string, bytes: ArrayBuffer | Uint8Array, expected?: string) {
    setBusy(true);
    try {
      const result = await checkDocument(name, bytes, latest);
      setTries((old) => [{ result, expected }, ...old].slice(0, 5));
      setFailed(undefined);
    } finally {
      setBusy(false);
    }
  }

  async function onFiles(files: FileList | null) {
    for (const f of Array.from(files ?? [])) await check(f.name, await f.arrayBuffer());
  }

  async function sample(file: string, edit = false) {
    const res = await fetch(`pdf/${file}`);
    if (!res.ok) {
      setFailed(`${file} could not be loaded (${res.status})`);
      return;
    }
    const bytes = new Uint8Array(await res.arrayBuffer());
    await check(edit ? `${file}, one byte changed` : file, edit ? flipOneByte(bytes) : bytes, POSTED?.memo_hex);
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setOver(false);
    void onFiles(e.dataTransfer.files);
  }

  const [last, ...older] = tries;
  const r = last?.result;
  const memo = r ? (r.match ? r.sha256 : (r.mismatch?.memo_hex ?? last.expected)) : POSTED?.memo_hex;

  return (
    <section id="tamper" className="band" aria-labelledby="tamper-h">
      <div className="wrap">
        <div className="tamper">
          <div className="tamper-do">
            <h2 id="tamper-h">Change one byte and nothing lines up</h2>
            <p>
              Your browser hashes the file and looks for the hash among the {POSTINGS.length} Commerce memos in this repo,{" "}
              {horizonNote}. The file never leaves your machine.
            </p>
            {SAMPLE && (
              <div className="samples">
                <button type="button" className="button button-line" onClick={() => void sample(SAMPLE.file)} disabled={busy}>
                  Check BEA’s PDF
                </button>
                <button type="button" className="button button-line" onClick={() => void sample(SAMPLE.file, true)} disabled={busy}>
                  Change one byte
                </button>
                {MISMATCH && (
                  <button type="button" className="button button-line" onClick={() => void sample(MISMATCH.file)} disabled={busy}>
                    Check a real mismatch
                  </button>
                )}
              </div>
            )}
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
              <span>{busy ? "Hashing…" : "Or drop any PDF here, or click to choose one"}</span>
            </label>
            {failed && (
              <p>
                <Status tone="bad">{failed}</Status>
              </p>
            )}
          </div>

          <div className="tamper-see">
            <HashPrint memo={memo} file={r?.sha256} size={480} />
            <div className="tamper-said" role="status">
              {r ? (
                <>
                  <h3>{r.name}</h3>
                  <Verdict r={r} />
                  {r.mismatch && <Mismatch m={r.mismatch} />}
                  <dl className="hashes">
                    <dt className="is-file">File</dt>
                    <dd>
                      <code>{r.sha256}</code>
                    </dd>
                    {memo && (
                      <>
                        <dt className="is-memo">Memo</dt>
                        <dd>
                          <code>{memo}</code>
                          {r.mismatch && (
                            <>
                              {" "}
                              <Ext href={commerceTx(r.mismatch.tx_hash)}>posting</Ext>
                            </>
                          )}
                        </dd>
                      </>
                    )}
                  </dl>
                </>
              ) : (
                POSTED &&
                SAMPLE && (
                  <>
                    <h3>What Commerce posted on {day(POSTED.posted_at)}</h3>
                    <p>
                      This pattern is the hash of {SAMPLE.file}, BEA’s {SAMPLE.extraction.label?.toLowerCase()} estimate for{" "}
                      {SAMPLE.extraction.period && periodName(SAMPLE.extraction.period)}. Try a file against it.
                    </p>
                  </>
                )
              )}
            </div>
          </div>
        </div>
        {older.length > 0 && (
          <ul className="tried">
            {older.map((o, i) => (
              <li key={`${o.result.sha256}-${i}`}>
                <strong>{o.result.name}</strong>
                <Status tone={o.result.match ? "good" : "bad"}>{o.result.match ? "Matched" : "Refused"}</Status>
                <Hash value={o.result.sha256} chars={16} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
