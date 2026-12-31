/** Shape of fixtures/storms/index.json, and a loader. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Download } from "./download";

export interface StormDocument {
  file: string;
  url: string;
  size: number;
  sha256: string;
  series: string;
  period: number;
  label: string;
  storm: string;
  name: string;
  /** Millibars */
  value: string;
  released_at: string;
}
export type StormIndexEntry = StormDocument & Download["meta"];

export interface StormIndexFile {
  description: string;
  generated_by: string;
  extractor: string;
  entries: StormIndexEntry[];
}

/** "PATRICIA" → "Hurricane Patricia". */
export const stormName = ({ name }: { name: string }) =>
  `Hurricane ${name[0]}${name.slice(1).toLowerCase()}`;

export function loadStormIndex(root: string): StormIndexFile {
  return JSON.parse(
    readFileSync(join(root, "fixtures/storms/index.json"), "utf8"),
  ) as StormIndexFile;
}
