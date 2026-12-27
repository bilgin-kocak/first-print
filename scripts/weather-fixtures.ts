/** Shape of fixtures/weather/index.json, a loader, and how one of its documents is read. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  STATIONS,
  bulletinText,
  extractCorrectedHigh,
  extractDailyHigh,
  sha256Hex,
  utf8,
  type DailyHigh,
} from "@first-print/core";
import type { Download } from "./download";

export interface WeatherDocument {
  file: string;
  url: string;
  size: number;
  /** Of the file. */
  sha256: string;
  /** Of the bulletin in it, which is the same in every archive: what the oracle stores. */
  doc_sha256: string;
  station: keyof typeof STATIONS;
  period: number;
  label: string;
  /** °F */
  value: string;
  released_at: string;
}
export type WeatherIndexEntry = WeatherDocument & Download["meta"];

export interface WeatherIndexFile {
  description: string;
  generated_by: string;
  extractor: string;
  entries: WeatherIndexEntry[];
}

export function loadWeatherIndex(root: string): WeatherIndexFile {
  return JSON.parse(
    readFileSync(join(root, "fixtures/weather/index.json"), "utf8"),
  ) as WeatherIndexFile;
}

/** The high that a document gives for the day it is there for. */
export function readWeather(
  raw: string,
  { station, period, label }: Pick<WeatherDocument, "station" | "period" | "label">,
): DailyHigh {
  const x =
    label === "CORRECTED"
      ? extractCorrectedHigh(raw, STATIONS[station], period)
      : extractDailyHigh(raw, STATIONS[station]);
  return x.ok && (x.period !== period || x.label !== label)
    ? { ok: false, reason: `it reads ${x.period} ${x.label}, not ${period} ${label}` }
    : x;
}

export const weatherHash = (raw: string) => sha256Hex(utf8(bulletinText(raw) ?? ""));
