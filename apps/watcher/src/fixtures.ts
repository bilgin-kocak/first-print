import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { OfficialPosting } from "@first-print/core";

/** Repository root: the nearest ancestor holding pnpm-workspace.yaml. */
export function repoRoot(start: string = process.cwd()): string {
  let dir = resolve(start);
  for (;;) {
    if (existsSync(join(dir, "pnpm-workspace.yaml"))) return dir;
    const parent = dirname(dir);
    if (parent === dir) throw new Error("not inside the first-print repository");
    dir = parent;
  }
}

export const paths = (root = repoRoot()) => ({
  postings: join(root, "fixtures/commerce/postings.json"),
  archivePostings: join(root, "fixtures/commerce/archive-postings.json"),
  horizonSample: join(root, "fixtures/commerce/horizon-sample.json"),
  beaDir: join(root, "fixtures/bea"),
  beaSources: join(root, "fixtures/bea/sources.json"),
  beaIndex: join(root, "fixtures/bea/index.json"),
});

export interface PostingsFile {
  account: string;
  network: "pubnet";
  rule: string;
  generated_by: string;
  scanned_at: string;
  horizon: {
    url: string;
    horizon_version: string;
    core_version: string;
    protocol: number;
    history_elder_ledger: number;
  };
  account_sequence: string;
  sequence_check: {
    first_seen: string | null;
    last_seen: string | null;
    gaps: Array<[string, string]>;
    last_equals_account_sequence: boolean;
  };
  postings: Array<OfficialPosting & { archive?: ArchiveRef }>;
  account_sourced_non_official: Array<{
    tx_hash: string;
    ledger: number;
    created_at: string;
    reason: string;
    data_source?: string;
  }>;
  rejected: Record<string, number>;
}

export interface ArchiveRef {
  archive: string;
  checkpoint: string;
  files: string[];
  note: string;
}

export interface ArchivePostingsFile {
  description: string;
  postings: Array<OfficialPosting & { archive: ArchiveRef }>;
  non_official: Array<{
    tx_hash: string;
    ledger: number;
    created_at: string;
    reason: string;
    archive: ArchiveRef;
  }>;
}

export interface BeaSource {
  file: string;
  url: string;
  /**
   * `prices` is the PCE price index. Q3 2025's two estimates have none: its series has no labels
   * for them.
   */
  expected: { label: string; period: number; value: string; prices?: string };
  /** For a posting whose memo is known NOT to match BEA's current file. */
  expected_posting_tx?: string;
  note?: string;
}

export interface BeaIndexEntry {
  file: string;
  url: string;
  retrieved_at: string;
  http: {
    status: number;
    content_length: number | null;
    last_modified: string | null;
    etag: string | null;
  };
  size: number;
  sha256: string;
  expected: BeaSource["expected"];
  extraction:
    | {
        ok: true;
        extractor: string;
        label: string;
        period: number;
        value: string;
        released_at: string;
        released_at_unix: number;
        bea_release: string | null;
        title: string;
        headline: string;
      }
    | { ok: false; reason: string };
  /** The PCE price index from the same document. */
  prices:
    | { ok: true; extractor: string; value: string; headline: string }
    | { ok: false; reason: string };
  posting: { tx_hash: string; posted_at: string; ledger: number; memo_hex: string } | null;
  /**
   * true: memo == sha256; false: a posting exists for this release but its memo differs; null: no
   * posting
   */
  memo_match: boolean | null;
  note?: string;
}

export interface BeaIndexFile {
  description: string;
  generated_by: string;
  pdfjs_dist: string;
  entries: BeaIndexEntry[];
}

export function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

export function writeJson(path: string, value: unknown): void {
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}
