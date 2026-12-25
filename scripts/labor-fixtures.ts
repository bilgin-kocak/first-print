/** Shapes of fixtures/labor/sources.json and index.json, and a loader. */
import { readFileSync } from "node:fs";
import { join } from "node:path";

export interface LaborSources {
  description: string;
  series: string;
  period: number;
  from: string;
  sources: Array<{ label: string; vintage: string; expected: string; bls_release: string }>;
}

export interface LaborIndexEntry {
  file: string;
  url: string;
  retrieved_at: string;
  http: { status: number; content_type: string | null; last_modified: string | null };
  size: number;
  sha256: string;
  series: string;
  period: number;
  label: string;
  vintage: string;
  bls_release: string;
  released_at: string;
  released_at_unix: number;
  expected: string;
  extraction:
    | {
        ok: true;
        extractor: string;
        value: string;
        level: string;
        previous: string;
        months_after: number;
      }
    | { ok: false; reason: string };
}

export interface LaborIndexFile {
  description: string;
  generated_by: string;
  extractor: string;
  entries: LaborIndexEntry[];
}

export function loadLaborIndex(root: string): LaborIndexFile {
  return JSON.parse(
    readFileSync(join(root, "fixtures/labor/index.json"), "utf8"),
  ) as LaborIndexFile;
}
