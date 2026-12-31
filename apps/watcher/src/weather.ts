/**
 * The weather service's daily reports and its forecast (packages/core/src/nws.ts has the rules for
 * reading a report). A report has to stand in the same words in two places: on the service's own
 * server, which keeps it for a week, and in Iowa State University's archive, which keeps it for
 * good. The record on the oracle links to the archive.
 */
import {
  bulletinText,
  extractDailyHigh,
  isoSeconds,
  periodDay,
  sha256Hex,
  utf8,
  type DailyHigh,
  type Station,
} from "@first-print/core";
import { HttpError, fetchJson, fetchWithRetry } from "./http";
import { RefusedError } from "./pipeline";

const SERVICE = "https://api.weather.gov";
const ARCHIVE = "https://mesonet.agron.iastate.edu/api/1/nwstext";
/** The archive's bulletins of one name, all in one answer. */
const ARCHIVE_LIST = "https://mesonet.agron.iastate.edu/cgi-bin/afos/retrieve.py";
/** More than it has of one name in a month. */
const AT_MOST = 999;
/** The service refuses programs that don't say what they are. */
const headers = { "User-Agent": "daily-report-reader/1.0" };
const DAY = 86_400_000;

/** A report that could be read, with its address in the archive and the hash of its text. */
export type WeatherReport = Extract<DailyHigh, { ok: true }> & { url: string; docSha256: string };

interface Listed {
  "@id": string;
  issuanceTime: string;
}

/**
 * Where the archive keeps a bulletin: the time it went out, then its heading, such as
 * 202612270635-KOKX-CDUS41-CLINYC. A correction has its letters at the end.
 */
export function archiveUrl(text: string, releasedAt: number): string {
  const [, kind, office, letters, name] =
    /^(\w{6}) (\w{4}) \d{6}(?: (\w{3}))?\n(\w{6})\n/.exec(text) ?? [];
  if (!name) throw new RefusedError("the bulletin has no name");
  const time = isoSeconds(releasedAt * 1000)
    .slice(0, 16)
    .replace(/\D/g, "");
  return `${ARCHIVE}/${[time, office, kind, name, letters].filter(Boolean).join("-")}`;
}

/**
 * The first report of the evening and the first of the next morning on one day's high, as far as
 * they are out. A report that can't be read is said and passed over.
 */
export async function dailyReports(
  station: Station,
  period: number,
  log: (msg: string) => void,
): Promise<WeatherReport[]> {
  const day = periodDay(period)!;
  const { "@graph": listed } = await fetchJson<{ "@graph": Listed[] }>(
    `${SERVICE}/products/types/CLI/locations/${station.code}`,
    { headers },
  );
  const first = new Map<string, WeatherReport>();
  const times = listed.map((p) => ({ url: p["@id"], at: Date.parse(p.issuanceTime) }));
  for (const { url, at } of times.sort((a, b) => a.at - b.at)) {
    if (at < day || at >= day + 2 * DAY) continue;
    const { productText } = await fetchJson<{ productText: string }>(url, { headers });
    const x = extractDailyHigh(productText, station);
    if (!x.ok) log(`${url}: ${x.reason}`);
    else if (x.period === period && !first.has(x.label)) {
      const text = bulletinText(productText)!;
      const docSha256 = sha256Hex(utf8(text));
      first.set(x.label, { ...x, docSha256, url: archiveUrl(text, x.releasedAt) });
    }
  }
  return [...first.values()];
}

/** A bulletin from the archive, without what the archive puts around it. */
export async function archivedBulletin(url: string): Promise<string> {
  const res = await fetchWithRetry(url, { headers });
  if (res.status === 404) throw new RefusedError(`${url}: the archive doesn't have it (yet)`);
  if (!res.ok) throw new HttpError(url, res.status);
  const text = bulletinText(await res.text());
  if (!text) throw new RefusedError(`${url}: this isn't one bulletin`);
  return text;
}

/**
 * Every bulletin of this name, such as CLINYC, that the archive has from one time until just before
 * another (Unix seconds).
 */
export async function archivedBetween(
  name: string,
  from: number,
  until: number,
): Promise<string[]> {
  const [sdate, edate] = [from, until].map((t) => `${isoSeconds(t * 1000).slice(0, 16)}Z`);
  const url = `${ARCHIVE_LIST}?pil=${name}&sdate=${sdate}&edate=${edate}&limit=${AT_MOST}&fmt=text`;
  const res = await fetchWithRetry(url, { headers });
  if (!res.ok) throw new HttpError(url, res.status);
  const all = await res.text();
  return all.split("\u0001").flatMap((raw) => bulletinText(raw) ?? []);
}

/** Refuses a report that the archive has in other words, or not yet. */
export async function confirmInArchive({ url, docSha256 }: WeatherReport): Promise<void> {
  const text = await archivedBulletin(url);
  if (sha256Hex(utf8(text)) !== docSha256)
    throw new RefusedError(`${url}: the weather service's own text is another one`);
}

interface Forecast {
  properties: {
    periods: Array<{
      startTime: string;
      isDaytime: boolean;
      temperature: number;
      temperatureUnit: string;
    }>;
  };
}

/** The high that the weather service forecasts for a day, in °F. */
export async function forecastHigh(station: Station, period: number): Promise<bigint> {
  const url = `${SERVICE}/gridpoints/${station.grid}/forecast`;
  const { properties } = await fetchJson<Forecast>(url, { headers });
  const date = isoSeconds(periodDay(period)).slice(0, 10);
  const [day, another] = properties.periods.filter(
    (p) => p.isDaytime && p.startTime.startsWith(date),
  );
  if (!day || another || day.temperatureUnit !== "F" || !Number.isInteger(day.temperature))
    throw new RefusedError(`${url}: it doesn't give one high for ${date}`);
  return BigInt(day.temperature);
}
