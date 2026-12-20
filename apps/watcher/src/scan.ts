import { COMMERCE_ACCOUNT, DEFAULT_HORIZON } from "@first-print/core";
import { scanAccount } from "./horizon";
import { paths, readJson, writeJson, type ArchivePostingsFile, type PostingsFile } from "./fixtures";

export const POSTING_RULE =
  "successful AND source_account = account AND memo_type = hash AND every operation is a payment from the account to itself";

/**
 * Scan Horizon (mainnet) and write fixtures/commerce/postings.json. Postings older than Horizon's retention window
 * come from fixtures/commerce/archive-postings.json (decoded from SDF's public history archive).
 */
export async function runScan(opts: { horizon?: string; out?: string; sampleOut?: string; root?: string } = {}) {
  const horizon = opts.horizon ?? process.env.HORIZON_PUBNET_URL ?? DEFAULT_HORIZON.pubnet;
  const p = paths(opts.root);
  const result = await scanAccount(horizon, COMMERCE_ACCOUNT);
  const archive = readJson<ArchivePostingsFile>(p.archivePostings);

  const horizonHashes = new Set(result.postings.map((x) => x.tx_hash));
  const archivePostings = archive.postings.filter((x) => !horizonHashes.has(x.tx_hash));
  const file: PostingsFile = {
    account: result.account,
    network: "pubnet",
    rule: POSTING_RULE,
    generated_by: "pnpm scan (apps/watcher/src/scan.ts)",
    scanned_at: result.scanned_at,
    horizon: {
      url: horizon,
      horizon_version: result.root.horizon_version,
      core_version: result.root.core_version,
      protocol: result.root.current_protocol_version,
      history_elder_ledger: result.root.history_elder_ledger,
    },
    account_sequence: result.account_sequence,
    sequence_check: result.sequence_check,
    postings: [...archivePostings, ...result.postings].sort((a, b) => a.ledger - b.ledger),
    account_sourced_non_official: [
      ...archive.non_official.map((x) => ({
        tx_hash: x.tx_hash,
        ledger: x.ledger,
        created_at: x.created_at,
        reason: x.reason,
        data_source: "history-archive",
      })),
      ...result.account_sourced_non_official.map((x) => ({ ...x, data_source: "horizon" })),
    ],
    rejected: result.rejected,
  };
  writeJson(opts.out ?? p.postings, file);
  if (opts.sampleOut) {
    writeJson(opts.sampleOut, {
      description:
        "Raw Horizon records (trimmed to the fields the filter reads) for filter tests: official postings and spam.",
      account: result.account,
      fetched_at: result.scanned_at,
      ...result.sample,
    });
  }
  return { file, result };
}
