/** Shape of fixtures/storms/index.json, and a loader. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MONTHS, isoSeconds, utcDay } from "@first-print/core";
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
  /** The day a report first came out, if this is a later version of it. */
  first_dated?: string;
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

/** A report that was updated says so in a footnote on its cover, with the date of the first one. */
const FIRST_DATED = /\bOriginal report dated? (\d{1,2}) ([A-Z][a-z]+) (\d{4})\b/;

export function firstDated(cover: string): string | undefined {
  const [, day, month, year] = FIRST_DATED.exec(cover) ?? [];
  const at = utcDay(
    Number(year),
    MONTHS.findIndex((m) => m === month),
    Number(day),
  );
  return at === undefined ? undefined : isoSeconds(at).slice(0, 10);
}

/** Whole days from a storm's first figure to the first version of its final report. */
export function daysToReport(bulletin: StormDocument, report: StormDocument): number {
  const midnight = (iso: string) => Date.parse(iso.slice(0, 10));
  return (
    (midnight(report.first_dated ?? report.released_at) - midnight(bulletin.released_at)) /
    86_400_000
  );
}

export function loadStormIndex(root: string): StormIndexFile {
  return JSON.parse(
    readFileSync(join(root, "fixtures/storms/index.json"), "utf8"),
  ) as StormIndexFile;
}
