/** The figures on the live oracle: what goes on it from committed documents, and rulings on it. */
import { readFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { SERIES } from "@first-print/core";
import type { VersionKey } from "@first-print/chain";
import type { ReleaseFigure } from "@first-print/core/extract";
import {
  RefusedError,
  proposeDailyHigh,
  proposeDocument,
  proposeLandfall,
  proposeParisHigh,
  proposePayems,
  ruleOnChallenge,
  skipVersion,
} from "@first-print/watcher";
import { loadLaborIndex } from "../labor-fixtures";
import { figuresToSkip } from "../live-state";
import { loadParisIndex } from "../paris-fixtures";
import { loadStormIndex } from "../storm-fixtures";
import { loadWeatherIndex, readWeather } from "../weather-fixtures";
import { open, openFor, openWeather, register, root, type Opts } from "./context";

/**
 * The GDP releases from Q4 2025 on that Commerce has posted a hash for. Two
 * earlier quarters are left out: Q2 2025's advance estimate is older than the
 * postings, and the oracle takes estimates in order. Q3 2025's estimates have
 * other names, INITIAL and UPDATED, which this series doesn't have.
 */
export const LIVE_PDFS = [
  "gdp4q25-adv.pdf",
  "gdp4q25-2nd.pdf",
  "gdp4q25-3rd.pdf",
  "gdp1q26-adv.pdf",
  "gdp1q26-2nd.pdf",
  "gdp1q26-3rd.pdf",
  "gdp2q26-adv.pdf",
  "gdp2q26-2nd.pdf",
  "gdp2q26-3rd.pdf",
  "gdp3q26-adv.pdf",
  "gdp3q26-2nd.pdf",
].map((f) => `fixtures/bea/${f}`);

export async function propose(o: Opts, pdfs: string[], figure?: ReleaseFigure) {
  const ctx = open(o);
  for (const p of pdfs)
    await proposeDocument(ctx, new Uint8Array(readFileSync(resolve(root, p))), {
      name: basename(p),
      figure,
    });
}

/** The PCE price index from the same documents: a second series behind the same hashes. */
export async function prices(o: Opts) {
  const ctx = open(o);
  await register(ctx, SERIES.US_PCE_PRICES_SAAR);
  await propose(o, LIVE_PDFS, "prices");
}

/**
 * The four versions of June 2025's jobs figure. Attested-only: BLS posts no hash that could back
 * them.
 */
export async function labor(o: Opts) {
  const ctx = open(o);
  for (const e of loadLaborIndex(root).entries) {
    const csv = readFileSync(join(root, "fixtures/labor", e.file), "utf8");
    await proposePayems(ctx, {
      label: e.label,
      period: e.period,
      csv,
      releasedAt: e.released_at_unix,
      sourceUrl: e.url,
    });
  }
}

/**
 * The pressure of two hurricanes at landfall, as given in the first bulletin and in the final
 * report. Attested-only: NHC posts no hash either.
 */
export async function storm(o: Opts) {
  const ctx = open(o);
  await register(ctx, SERIES.NHC_LANDFALL_MB);
  for (const e of loadStormIndex(root).entries)
    await proposeLandfall(ctx, readFileSync(join(root, "fixtures/storms", e.file)), e.url);
}

/**
 * The three official highs of July 4, 2026 in Houston: that evening's, the next morning's and the
 * corrected one. Attested-only: the weather service posts no hash either.
 */
export async function houston(o: Opts, path: string) {
  const ctx = openWeather(o, path);
  await register(ctx, SERIES.HOU_HIGH_TEMP_F);
  for (const e of loadWeatherIndex(root).entries.filter((x) => x.station === "HOU")) {
    const x = readWeather(readFileSync(join(root, "fixtures/weather", e.file), "utf8"), e);
    if (!x.ok) throw new RefusedError(`${e.file}: ${x.reason}`);
    const report = { ...x, url: e.url, docSha256: e.doc_sha256 };
    await proposeDailyHigh(ctx, SERIES.HOU_HIGH_TEMP_F.id, report);
  }
}

/**
 * Paris's highest temperature on April 6 and April 15, 2026: from the airport's reports, which bets
 * paid on, and from the climate record. Attested-only as well.
 */
export async function paris(o: Opts, path: string) {
  const ctx = openWeather(o, path);
  await register(ctx, SERIES.PAR_HIGH_TEMP_C);
  for (const { file, url, ...which } of loadParisIndex(root).entries)
    await proposeParisHigh(ctx, which, readFileSync(join(root, "fixtures/paris", file)), url);
}

export async function skip(o: Opts, release: VersionKey) {
  const ctx = openFor(o, release.series);
  for (const figure of figuresToSkip(ctx.file.data, release)) await skipVersion(ctx, figure);
}

export async function rule(o: Opts, figure: VersionKey, ruling: string) {
  if (ruling !== "keep" && ruling !== "void")
    throw new Error(`rule "keep" or "void", not ${JSON.stringify(ruling)}`);
  await ruleOnChallenge(openFor(o, figure.series), figure, ruling === "keep");
}
