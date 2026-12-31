import { useState, type DragEvent } from "react";
import type { OfficialPosting } from "@first-print/core";
import { useAction } from "../action";
import { commerceTx } from "../config";
import { FIXTURES, POSTINGS, type FixtureDoc } from "../data";
import { day, labelName, periodName, utc } from "../format";
import { sha256Hex } from "../hash";
import { latestPostings } from "../horizon";
import { loadPdf } from "../pdf";
import { useReadings, type Reading } from "../readings";
import { REFUSED, compare, flipOneByte, type Comparison } from "../tamper";
import { HashPrint } from "./HashPrint";
import { Button, Ext, Fold, Hash, Status } from "./ui";

const SAMPLE = FIXTURES.find((f) => f.file === "gdp3q26-2nd.pdf") ?? FIXTURES.at(-1);
const MISMATCH = REFUSED[0];

/** Which release a document is: "second estimate for Q3 2026". */
const estimate = ({ extraction: { label = "", period = 0 } }: FixtureDoc) =>
  `${labelName(label).toLowerCase()} for ${periodName(period)}`;

/** The server's date for a refused file, when it is later than the posting. */
function replacedAfter(m: NonNullable<Comparison["mismatch"]>): string | undefined {
  const at = Date.parse(m.doc.http?.last_modified ?? "");
  return at > Date.parse(m.posted_at) ? utc(new Date(at).toISOString()) : undefined;
}

/** One try, and the memo its file should have had, when the visitor picked a sample. */
interface Try {
  name: string;
  sha256: string;
  expected?: string;
}

/** The posting behind the sample, which the panel shows before anyone tries a file. */
const POSTED = SAMPLE?.posting;

type Latest = Reading<readonly OfficialPosting[]>;

/** A new one of these asks Horizon again. */
const askHorizon = () => ({ latest: () => latestPostings() });

/** Which memos a file is compared with besides the committed ones. */
function andNewer(latest: Latest): string {
  if (latest.state === "loading") return "and the latest ones, still loading from Horizon";
  if (latest.state === "failed") return "and Horizon can’t be reached, so only those count here";
  const fresh = latest.value.filter((p) => !POSTINGS.some((c) => c.tx_hash === p.tx_hash)).length;
  if (fresh === 0) return "and Horizon shows nothing newer right now";
  return `plus ${fresh} newer posting${fresh === 1 ? "" : "s"} read from Horizon just now`;
}

/** No memo has the hash. Only with Horizon's latest postings at hand is that the last word. */
function noMatch(latest: Latest): { tone: "bad" | "info"; text: string; but: string } {
  if (latest.state === "ok")
    return {
      tone: "bad",
      text: "No match",
      but: ", so First Print’s pipeline refuses to attest this file",
    };
  return {
    tone: "info",
    text: "No match so far",
    but:
      latest.state === "loading"
        ? ". The latest postings are still loading from Horizon."
        : ". Horizon can’t be reached, so a newer posting could still have it.",
  };
}

function Verdict({ r, latest }: { r: Comparison; latest: Latest }) {
  if (r.match) {
    return (
      <p>
        <Status tone="good">Matches</Status> the memo Commerce posted on{" "}
        <Ext href={commerceTx(r.match.tx_hash)}>{utc(r.match.posted_at)}</Ext>
        {r.match.doc && <span>, BEA’s {estimate(r.match.doc)}</span>}
      </p>
    );
  }
  const { tone, text, but } = noMatch(latest);
  return (
    <p>
      <Status tone={tone}>{text}</Status> among {r.compared} Commerce memos{but}
    </p>
  );
}

function Mismatch({ m }: { m: NonNullable<Comparison["mismatch"]> }) {
  const later = replacedAfter(m);
  return (
    <p>
      Nobody edited this one here. It is the file <Ext href={m.doc.url}>bea.gov served</Ext> on{" "}
      {day(m.doc.retrieved_at)} as its {estimate(m.doc)}. Commerce posted a different hash for that
      release on {utc(m.posted_at)}.
      {later && ` BEA’s server dates this copy ${later}, after the posting.`}
    </p>
  );
}

export function TamperPanel() {
  const [horizon, setHorizon] = useState(askHorizon);
  const latest: Latest = useReadings(horizon)("latest");
  const [tries, setTries] = useState<Try[]>([]);
  const [over, setOver] = useState(false);
  const { busy, failed, run } = useAction();

  /** Hashes these files, one after the other, and says which of them couldn't be read. */
  const check = (
    files: ReadonlyArray<{ name: string; load: () => Promise<ArrayBuffer | Uint8Array> }>,
    expected?: string,
  ) => {
    // Commerce may have posted since the page was opened.
    setHorizon(askHorizon);
    return run(async () => {
      const unread: string[] = [];
      for (const { name, load } of files) {
        try {
          const sha256 = await sha256Hex(await load());
          setTries((old) => [{ name, sha256, expected }, ...old].slice(0, 5));
        } catch (e) {
          console.warn(e);
          unread.push(name);
        }
      }
      if (unread.length) return `${unread.join(", ")} couldn’t be read. Try again.`;
    });
  };

  const onFiles = (files: FileList | null) => {
    const chosen = Array.from(files ?? []);
    if (chosen.length)
      void check(chosen.map((f) => ({ name: f.name, load: () => f.arrayBuffer() })));
  };

  const sample = (file: string) =>
    check([{ name: file, load: () => loadPdf(file) }], POSTED?.memo_hex);
  const edited = (file: string) =>
    check(
      [{ name: `${file}, one byte changed`, load: async () => flipOneByte(await loadPdf(file)) }],
      POSTED?.memo_hex,
    );

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setOver(false);
    onFiles(e.dataTransfer.files);
  }

  // Worked out anew whenever the list from Horizon changes.
  const compared = tries.map((t) => ({
    ...t,
    ...compare(t.sha256, latest.state === "ok" ? latest.value : []),
  }));
  const [r, ...older] = compared;
  const memo = r ? (r.match ? r.sha256 : (r.mismatch?.memo_hex ?? r.expected)) : POSTED?.memo_hex;
  const none = noMatch(latest);

  return (
    <Fold
      id="tamper"
      title="Change one byte and nothing lines up"
      say="Check BEA’s file, a changed one or your own"
    >
      <div className="tamper">
        <div className="tamper-do">
          <p>
            Your browser hashes the file and looks for the hash among {POSTINGS.length} memos that
            Commerce has posted, {andNewer(latest)}. The file never leaves your machine.
          </p>
          {SAMPLE && (
            <div className="samples">
              <Button
                className="button button-line"
                off={busy}
                onClick={() => void sample(SAMPLE.file)}
              >
                Check BEA’s PDF
              </Button>
              <Button
                className="button button-line"
                off={busy}
                onClick={() => void edited(SAMPLE.file)}
              >
                Change one byte
              </Button>
              {MISMATCH && (
                <Button
                  className="button button-line"
                  off={busy}
                  onClick={() => void sample(MISMATCH.file)}
                >
                  Check a real mismatch
                </Button>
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
            <input
              type="file"
              accept="application/pdf,.pdf"
              multiple
              onChange={(e) => {
                onFiles(e.target.files);
                // Or the same file, edited and chosen again, would change nothing.
                e.target.value = "";
              }}
            />
            <span>{busy ? "Hashing…" : "Or drop any PDF here, or click to choose one"}</span>
          </label>
          {failed && (
            <p role="alert">
              <Status tone="bad">{failed}</Status>
            </p>
          )}
        </div>

        <div className="tamper-see">
          <HashPrint memo={memo} file={r?.sha256} size={200} />
          <div className="tamper-said" role="status">
            {r ? (
              <>
                <h4>{r.name}</h4>
                <Verdict r={r} latest={latest} />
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
                  <h4>What Commerce posted on {day(POSTED.posted_at)}</h4>
                  <p>
                    This pattern is the hash of {SAMPLE.file}, BEA’s {estimate(SAMPLE)}. Try a file
                    against it.
                  </p>
                </>
              )
            )}
          </div>
        </div>
        {older.length > 0 && (
          <ul className="tried">
            {older.map((o, i) => (
              <li key={`${o.sha256}-${i}`}>
                <strong>{o.name}</strong>
                <Status tone={o.match ? "good" : none.tone}>
                  {o.match ? "Matches" : none.text}
                </Status>
                <Hash value={o.sha256} chars={16} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </Fold>
  );
}
