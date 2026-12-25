/**
 * fp verify (SPEC §6.3): an independent check that anyone can run. It reads
 * the posting from mainnet (Horizon, or SDF's history archive for postings
 * older than Horizon keeps), downloads the PDF from bea.gov, hashes and
 * extracts it, and compares the result with the oracle's record.
 */
import type { Vintage } from "@first-print/bindings/oracle";
import {
  bytesToHex,
  classifyTransaction,
  extractorHash,
  formatPeriod,
  scaled,
  unixSeconds,
  type OfficialPosting,
} from "@first-print/core";
import {
  extractReleaseFromPdf,
  type ExtractResult,
  type GdpExtraction,
} from "@first-print/core/extract";
import {
  HttpError,
  SDF_ARCHIVE,
  archiveTransaction,
  downloadPdf,
  fetchTransaction,
  matchMemo,
  officialPostingsSince,
  paths,
  readJson,
  type ArchivePostingsFile,
  type BeaIndexFile,
  type PostingsFile,
} from "@first-print/watcher";

export interface OracleRecordView {
  label: string;
  attempt: number;
  value: bigint;
  releasedAt: bigint;
  docSha256: string;
  tier: string;
  anchorTx: string;
  anchorLedger: number;
  anchorPostedAt: bigint;
  /** sha256 of the extractor ID that the attestors signed. */
  extractor: string;
  status: string;
  finalizesAt: bigint;
}

/** The parts of a contract record that `verifyPosting` compares and prints. */
export function recordView(v: Vintage): OracleRecordView {
  return {
    label: v.input.label,
    attempt: v.attempt,
    value: v.input.value,
    releasedAt: v.input.released_at,
    docSha256: bytesToHex(v.input.doc_sha256),
    tier: v.input.anchor.tier.tag,
    anchorTx: bytesToHex(v.input.anchor.tx_hash),
    anchorLedger: v.input.anchor.ledger,
    anchorPostedAt: v.input.anchor.posted_at,
    extractor: bytesToHex(v.input.extractor),
    status: v.status.tag,
    finalizesAt: v.finalizes_at,
  };
}

export interface VerifyOptions {
  root: string;
  horizon: string;
  archive?: string;
  /** Use the committed fixtures only: no Horizon, archive or bea.gov. */
  offline?: boolean;
  /** Reads the oracle's records for (series, period); absent = no oracle check. */
  readPeriod?: (series: string, period: number) => Promise<OracleRecordView[]>;
  oracleName?: string;
}

export interface Row {
  /** null: not checked */
  ok: boolean | null;
  check: string;
  detail: string;
}

export interface VerifyResult {
  txHash: string;
  ok: boolean;
  rows: Row[];
  posting?: OfficialPosting;
  extraction?: GdpExtraction;
}

/** The postings in the repo: Horizon's, and older ones that were read from the history archive. */
function committedPostings(root: string): OfficialPosting[] {
  const p = paths(root);
  return [
    ...readJson<PostingsFile>(p.postings).postings,
    ...readJson<ArchivePostingsFile>(p.archivePostings).postings,
  ];
}

/**
 * The transaction from Horizon or, when it is older than Horizon keeps, from the history archive.
 */
async function readTransaction(txHash: string, o: VerifyOptions) {
  try {
    return {
      ...(await fetchTransaction(o.horizon, txHash)),
      source: "horizon",
      from: "Horizon mainnet",
    } as const;
  } catch (e) {
    if (!(e instanceof HttpError && e.status === 404)) throw e;
  }
  const known = readJson<ArchivePostingsFile>(paths(o.root).archivePostings).postings.find(
    (x) => x.tx_hash === txHash,
  );
  if (!known) return undefined;
  const { checkpoint } = known.archive;
  const { tx, ops } = await archiveTransaction(txHash, {
    checkpoint,
    archive: o.archive ?? SDF_ARCHIVE,
  });
  return {
    tx,
    ops,
    source: "history-archive",
    from: `SDF history archive checkpoint ${checkpoint}`,
  } as const;
}

async function readPosting(
  txHash: string,
  o: VerifyOptions,
): Promise<{ row: Row; posting?: OfficialPosting }> {
  const row = (ok: boolean, detail: string): Row => ({ ok, check: "Commerce posting", detail });
  if (o.offline) {
    const posting = committedPostings(o.root).find((x) => x.tx_hash === txHash);
    if (!posting)
      return { row: row(false, "not in the committed fixtures (run without --offline)") };
    return {
      posting,
      row: row(
        true,
        `from fixtures (offline, not re-fetched): ledger ${posting.ledger}, ${posting.posted_at}`,
      ),
    };
  }
  const found = await readTransaction(txHash, o);
  if (!found)
    return {
      row: row(false, "not on Horizon, and no history-archive checkpoint is recorded for it"),
    };
  const c = classifyTransaction(found.tx, found.ops);
  if (!c.official) return { row: row(false, `not an official posting: ${c.reason}`) };
  const posting = { ...c.posting, data_source: found.source };
  return {
    posting,
    row: row(
      true,
      `official self-payment with MEMO_HASH, ${found.from}, ledger ${posting.ledger}, ${posting.posted_at}`,
    ),
  };
}

/**
 * The document whose hash is the memo: BEA's file, else the committed copy of it. The row says
 * which one it was, and why.
 */
async function readDocument(
  memo: string,
  o: VerifyOptions,
): Promise<{ row: Row; bytes?: Uint8Array }> {
  const row = (ok: boolean, detail: string): Row => ({ ok, check: "Document hash", detail });
  const entry = readJson<BeaIndexFile>(paths(o.root).beaIndex).entries.find(
    (e) => e.sha256 === memo,
  );
  if (entry && !o.offline) {
    let why: string;
    try {
      const pdf = await downloadPdf(entry.url);
      if (pdf.sha256 === memo)
        return { bytes: pdf.bytes, row: row(true, `sha256(${entry.url}) = memo ${memo}`) };
      why = `bea.gov now serves different bytes (sha256 ${pdf.sha256})`;
    } catch (e) {
      why =
        e instanceof HttpError
          ? `bea.gov answers HTTP ${e.status} for ${entry.url}`
          : `bea.gov unreachable (${(e as Error).message})`;
    }
    const copy = await matchMemo(memo, { root: o.root });
    if (copy.matched && copy.source === "fixture") {
      return {
        bytes: copy.bytes,
        row: row(
          true,
          `${why}; the committed copy, retrieved ${entry.retrieved_at}, hashes to memo ${memo}`,
        ),
      };
    }
  }
  const m = await matchMemo(memo, { online: !o.offline, root: o.root });
  if (!m.matched) return { row: row(false, `no BEA GDP PDF hashes to memo ${memo} (${m.reason})`) };
  if (m.source === "fixture")
    return {
      bytes: m.bytes,
      row: row(true, `sha256(fixtures/bea/${m.entry.file}) = memo ${memo}`),
    };
  return { bytes: m.pdf.bytes, row: row(true, `sha256(${m.pdf.url}) = memo ${memo}`) };
}

const pct = (tenths: bigint) => `${scaled(tenths, 1)}%`;

const storedExtractor = (ex: GdpExtraction) => bytesToHex(extractorHash(ex.extractor));
const sameFigure = (rec: OracleRecordView, ex: GdpExtraction) =>
  rec.value === ex.value && rec.label === ex.label && rec.releasedAt === BigInt(ex.releasedAt);
const sameAnchor = (rec: OracleRecordView, posting: OfficialPosting) =>
  rec.tier === "GovAnchored" &&
  rec.anchorTx === posting.tx_hash &&
  rec.anchorLedger === posting.ledger &&
  rec.anchorPostedAt === BigInt(unixSeconds(posting.posted_at));
const recordFor = (records: readonly OracleRecordView[], posting: OfficialPosting) =>
  records.find((v) => v.docSha256 === posting.memo_hex && v.status !== "Voided");

/** The growth figure against the oracle's record, one row per part. */
async function growthRows(
  ex: GdpExtraction,
  posting: OfficialPosting,
  o: VerifyOptions,
): Promise<Row[]> {
  if (!o.readPeriod)
    return [{ ok: null, check: "Oracle record", detail: "not checked (--no-oracle or --offline)" }];
  const records = await o.readPeriod(ex.series, ex.period);
  const rec = recordFor(records, posting);
  if (!rec) {
    const oracle = o.oracleName ?? "the oracle";
    const detail = records.length
      ? `${oracle} has no live record for this document in ${ex.series} ${ex.period}`
      : `${oracle} holds no version of ${ex.series} ${formatPeriod(ex.period)}: it was never proposed there. --no-oracle checks only the posting, the PDF and the extraction`;
    return [{ ok: false, check: "Oracle record", detail }];
  }
  const extractor = storedExtractor(ex);
  return [
    {
      ok: true,
      check: "Oracle record",
      detail: `${ex.series} ${ex.period} ${rec.label} attempt ${rec.attempt}, ${rec.tier}, status ${rec.status}${rec.status === "Proposed" ? ` (final from ${new Date(Number(rec.finalizesAt) * 1000).toISOString()})` : ""}, ${o.oracleName ?? "oracle"}`,
    },
    {
      ok: sameFigure(rec, ex),
      check: "Oracle value",
      detail: `stored ${rec.label} ${pct(rec.value)} released ${new Date(Number(rec.releasedAt) * 1000).toISOString()}; extracted ${ex.label} ${pct(ex.value)}`,
    },
    {
      ok: rec.extractor === extractor,
      check: "Oracle extractor",
      detail:
        rec.extractor === extractor
          ? `stored ${ex.extractor} (sha256 ${extractor})`
          : `stored sha256 ${rec.extractor}, which is not ${ex.extractor} (sha256 ${extractor})`,
    },
    {
      ok: sameAnchor(rec, posting),
      check: "Oracle anchor",
      detail: `stored tx ${rec.anchorTx}, ledger ${rec.anchorLedger}, posted ${new Date(Number(rec.anchorPostedAt) * 1000).toISOString()}`,
    },
  ];
}

/** The PCE price index from the same document, and its record where the oracle has one. */
async function pricesRow(
  prices: ExtractResult,
  posting: OfficialPosting,
  o: VerifyOptions,
): Promise<Row> {
  const check = "PCE prices";
  if (!prices.ok) return { ok: null, check, detail: prices.reason };
  const ex = prices.extraction;
  const read = `${ex.valueText}% in the same document, ${ex.extractor}`;
  if (!o.readPeriod) return { ok: true, check, detail: read };
  const rec = recordFor(await o.readPeriod(ex.series, ex.period), posting);
  if (!rec) return { ok: null, check, detail: `${read}; this oracle has no record of it` };
  const differs = [
    sameFigure(rec, ex) ? "" : `stored ${rec.label} ${pct(rec.value)}`,
    rec.extractor === storedExtractor(ex) ? "" : `extractor sha256 ${rec.extractor}`,
    sameAnchor(rec, posting) ? "" : `anchor ${rec.anchorTx}`,
  ].filter(Boolean);
  if (differs.length)
    return { ok: false, check, detail: `${read}, but the oracle has ${differs.join(", ")}` };
  return {
    ok: true,
    check,
    detail: `${read}; stored in ${ex.series} with the same posting, status ${rec.status}`,
  };
}

export async function verifyPosting(txHashArg: string, o: VerifyOptions): Promise<VerifyResult> {
  const txHash = txHashArg.toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(txHash)) throw new Error("expected a 64-hex transaction hash");
  const rows: Row[] = [];
  const done = (extra: Partial<VerifyResult> = {}): VerifyResult => ({
    txHash,
    rows,
    ok: rows.every((r) => r.ok !== false),
    ...extra,
  });

  const { row: postingRow, posting } = await readPosting(txHash, o);
  rows.push(postingRow);
  if (!posting) return done();

  const doc = await readDocument(posting.memo_hex, o);
  rows.push(doc.row);
  if (!doc.bytes) return done({ posting });

  const { growth, prices } = await extractReleaseFromPdf(doc.bytes);
  if (!growth.ok) {
    rows.push({ ok: false, check: "Extraction", detail: `refused: ${growth.reason}` });
    return done({ posting });
  }
  const ex = growth.extraction;
  const outBeforePosting = ex.releasedAt <= unixSeconds(posting.posted_at);
  const released = `released ${ex.releasedAtIso}${outBeforePosting ? "" : ", which is after its hash was posted"}`;
  rows.push(
    {
      ok: outBeforePosting,
      check: "Extraction",
      detail: `${ex.label} ${ex.year}Q${ex.quarter} = ${ex.valueText}% (value ${ex.value}), ${released}, ${ex.extractor}`,
    },
    ...(await growthRows(ex, posting, o)),
    await pricesRow(prices, posting, o),
  );
  return done({ posting, extraction: ex });
}

/**
 * Official postings on a UTC date: from the committed fixtures or, for one that is newer than they
 * are, from `horizon`.
 */
export async function postingsOnDate(
  root: string,
  date: string,
  horizon?: string,
): Promise<string[]> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("expected YYYY-MM-DD");
  const on = (all: readonly OfficialPosting[]) => [
    ...new Set(all.filter((x) => x.posted_at.startsWith(date)).map((x) => x.tx_hash)),
  ];
  const known = on(committedPostings(root));
  if (known.length > 0 || !horizon) return known;
  return on((await officialPostingsSince(horizon, `${date}T00:00:00Z`)).postings);
}

export function renderResult(r: VerifyResult): string {
  const mark = (ok: boolean | null) => (ok === null ? "➖" : ok ? "✅" : "❌");
  const width = Math.max(...r.rows.map((x) => x.check.length));
  const lines = [`fp verify ${r.txHash}`];
  for (const row of r.rows)
    lines.push(`  ${mark(row.ok)} ${row.check.padEnd(width)}  ${row.detail}`);
  lines.push(r.ok ? "  result: verified" : "  result: NOT verified");
  return lines.join("\n");
}
