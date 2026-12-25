/**
 * `pnpm scan`: finds every official posting on the Commerce account and writes
 * fixtures/commerce/postings.json.
 */
import {
  COMMERCE_ACCOUNT,
  DEFAULT_HORIZON,
  classifyTransaction,
  isoSeconds,
  sequenceGaps,
  type HorizonOperation,
  type HorizonTransaction,
  type OfficialPosting,
} from "@first-print/core";
import { accountHistory, type HorizonRoot, type TransactionWithOps } from "./horizon";
import { fetchJson } from "./http";
import {
  paths,
  readJson,
  writeJson,
  type ArchivePostingsFile,
  type PostingsFile,
} from "./fixtures";

const POSTING_RULE =
  "successful AND source_account = account AND memo_type = hash AND every operation is a payment from the account to itself";

type NonOfficial = PostingsFile["account_sourced_non_official"][number];

/**
 * Sorts the account's transactions into official postings, others that the account sent, and the
 * rest by why it was rejected.
 */
function classifyAll(history: readonly TransactionWithOps[]) {
  const postings: OfficialPosting[] = [];
  const nonOfficial: NonOfficial[] = [];
  const rejected: Record<string, number> = {};
  for (const { tx, ops } of history) {
    const c = classifyTransaction(tx, ops);
    if (c.official) {
      postings.push(c.posting);
      continue;
    }
    rejected[c.reason] = (rejected[c.reason] ?? 0) + 1;
    if (tx.source_account !== COMMERCE_ACCOUNT) continue;
    nonOfficial.push({
      tx_hash: tx.hash,
      ledger: tx.ledger,
      created_at: tx.created_at,
      reason: c.reason,
      data_source: "horizon",
    });
  }
  return { postings, nonOfficial, rejected };
}

/**
 * An account numbers its transactions without a gap. So these numbers show
 * whether Horizon left out one that the account sent, which could be a
 * posting. Then this throws, because a list with a hole in it would mislead.
 */
function checkSequence(
  history: readonly TransactionWithOps[],
  accountSequence: string,
): PostingsFile["sequence_check"] {
  const sent = history
    .filter(({ tx }) => tx.source_account === COMMERCE_ACCOUNT)
    .map(({ tx }) => BigInt(tx.source_account_sequence));
  const sorted = [...new Set(sent)].sort((a, b) => (a < b ? -1 : 1));
  const [first, last] = [sorted[0], sorted.at(-1)];
  const missing = sequenceGaps(sorted).map(([a, b]) => `${a} to ${b}`);
  if (last !== undefined && last < BigInt(accountSequence))
    missing.push(`${last + 1n} to ${accountSequence}`);
  if (missing.length)
    throw new Error(
      `Horizon left out transactions that ${COMMERCE_ACCOUNT} sent, with the numbers ${missing.join(", ")}. Nothing was written; scan again`,
    );
  return {
    first_seen: first?.toString() ?? null,
    last_seen: last?.toString() ?? null,
    gaps: [],
    last_equals_account_sequence: last?.toString() === accountSequence,
  };
}

/**
 * Scans Horizon (mainnet) and writes the file. Postings that are older than
 * what Horizon keeps come from fixtures/commerce/archive-postings.json, which
 * was read from SDF's public history archive.
 */
export async function runScan(
  opts: { horizon?: string; out?: string; sampleOut?: string; root?: string } = {},
): Promise<PostingsFile> {
  const horizon = opts.horizon ?? process.env.HORIZON_PUBNET_URL ?? DEFAULT_HORIZON.pubnet;
  const p = paths(opts.root);
  const root = await fetchJson<HorizonRoot>(`${horizon}/`);
  const { sequence } = await fetchJson<{ sequence: string }>(
    `${horizon}/accounts/${COMMERCE_ACCOUNT}`,
  );
  const history = await accountHistory(horizon, COMMERCE_ACCOUNT);
  const scanned_at = isoSeconds();

  const sequence_check = checkSequence(history, sequence);
  const { postings, nonOfficial, rejected } = classifyAll(history);
  const archive = readJson<ArchivePostingsFile>(p.archivePostings);
  const onHorizon = new Set(postings.map((x) => x.tx_hash));
  const file: PostingsFile = {
    account: COMMERCE_ACCOUNT,
    network: "pubnet",
    rule: POSTING_RULE,
    generated_by: "pnpm scan (apps/watcher/src/scan.ts)",
    scanned_at,
    horizon: {
      url: horizon,
      horizon_version: root.horizon_version,
      core_version: root.core_version,
      protocol: root.current_protocol_version,
      history_elder_ledger: root.history_elder_ledger,
    },
    account_sequence: sequence,
    sequence_check,
    postings: [...archive.postings.filter((x) => !onHorizon.has(x.tx_hash)), ...postings].sort(
      (a, b) => a.ledger - b.ledger,
    ),
    account_sourced_non_official: [
      ...archive.non_official.map(({ tx_hash, ledger, created_at, reason }) => ({
        tx_hash,
        ledger,
        created_at,
        reason,
        data_source: "history-archive",
      })),
      ...nonOfficial,
    ],
    rejected,
  };
  writeJson(opts.out ?? p.postings, file);
  if (opts.sampleOut) {
    writeJson(opts.sampleOut, {
      description:
        "Raw Horizon records (trimmed to the fields the filter reads) for filter tests: official postings and spam.",
      account: COMMERCE_ACCOUNT,
      fetched_at: scanned_at,
      ...sampleRecords(history),
    });
  }
  return file;
}

const TX_FIELDS = [
  "hash",
  "ledger",
  "created_at",
  "source_account",
  "source_account_sequence",
  "memo_type",
  "memo",
  "successful",
  "operation_count",
  "paging_token",
  "fee_charged",
] as const satisfies ReadonlyArray<keyof HorizonTransaction>;

const OP_FIELDS = [
  "id",
  "type",
  "transaction_hash",
  "source_account",
  "from",
  "to",
  "asset_type",
  "asset_code",
  "asset_issuer",
  "amount",
  "transaction_successful",
] as const satisfies ReadonlyArray<keyof HorizonOperation>;

const pick = <T extends object>(record: T, fields: ReadonlyArray<keyof T>) =>
  Object.fromEntries(fields.flatMap((f) => (record[f] === undefined ? [] : [[f, record[f]]])));

/**
 * Real records for the filter's tests: the first three postings, and one spam transaction for each
 * type of operation.
 */
function sampleRecords(history: readonly TransactionWithOps[]) {
  const kinds = new Set<string>();
  let official = 0;
  const chosen = history.filter(({ tx, ops }) => {
    if (classifyTransaction(tx, ops).official) return ++official <= 3;
    const kind = ops[0]?.type ?? "none";
    if (tx.source_account === COMMERCE_ACCOUNT || kinds.has(kind)) return false;
    kinds.add(kind);
    return true;
  });
  return {
    transactions: chosen.map(({ tx }) => pick(tx, TX_FIELDS)),
    operations: chosen.flatMap(({ ops }) => ops.map((op) => pick(op, OP_FIELDS))),
  };
}
