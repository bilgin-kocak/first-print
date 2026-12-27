/**
 * Download the US National Weather Service's reports on two days' highs from Iowa State
 * University's archive, hash and extract them, and write fixtures/weather/index.json. Houston's
 * July 4, 2026 has three official highs. Needs network access. Documents already there are kept
 * unless --refresh is given.
 *
 *   pnpm fetch:weather [--refresh]
 */
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { NWS_EXTRACTOR_ID, isoSeconds, sha256Hex } from "@first-print/core";
import { repoRoot, writeJson } from "@first-print/watcher";
import { download, keepOrFetch, recordedDownload } from "./download";
import {
  loadWeatherIndex,
  readWeather,
  weatherHash,
  type WeatherIndexEntry,
  type WeatherIndexFile,
} from "./weather-fixtures";

const SOURCES = [
  { id: "202607042127-KHGX-CDUS44-CLIHOU", period: 20260704, label: "EVENING", expected: 98n },
  { id: "202607050700-KHGX-CDUS44-CLIHOU", period: 20260704, label: "MORNING", expected: 99n },
  { id: "202607131410-KHGX-CXUS54-CF6HOU", period: 20260704, label: "CORRECTED", expected: 95n },
  { id: "202612262135-KOKX-CDUS41-CLINYC", period: 20261226, label: "EVENING", expected: 47n },
  { id: "202612270635-KOKX-CDUS41-CLINYC", period: 20261226, label: "MORNING", expected: 47n },
];

const root = repoRoot();
const dir = join(root, "fixtures/weather");
mkdirSync(dir, { recursive: true });
const known = existsSync(join(dir, "index.json")) ? loadWeatherIndex(root).entries : [];

const entries: WeatherIndexEntry[] = [];
for (const { id, period, label, expected } of SOURCES) {
  const file = `${id}.txt`;
  const url = `https://mesonet.agron.iastate.edu/api/1/nwstext/${id}`;
  const old = recordedDownload(known.find((e) => e.file === file));
  const { bytes, meta } = await keepOrFetch(join(dir, file), old, () => download(url));
  const raw = new TextDecoder().decode(bytes);
  const station = id.endsWith("HOU") ? "HOU" : "NYC";
  const x = readWeather(raw, { station, period, label });
  if (!x.ok) throw new Error(`refusing ${url}: ${x.reason}`);
  if (x.value !== expected) throw new Error(`${url} reads ${x.value}, expected ${expected}`);
  entries.push({
    file,
    url,
    ...meta,
    size: bytes.length,
    sha256: sha256Hex(bytes),
    doc_sha256: weatherHash(raw),
    station,
    period,
    label,
    value: x.value.toString(),
    released_at: isoSeconds(x.releasedAt * 1000),
  });
  console.log(`✅ ${label} ${file}: ${x.value}°F, out ${entries.at(-1)!.released_at}`);
}

const out: WeatherIndexFile = {
  description:
    "US National Weather Service documents that give a day's highest temperature, as Iowa State University's archive serves them. Attested-only: the service posts no hash of them. doc_sha256 is the hash of the bulletin alone, from its heading to its last word without spaces at the ends of lines, because each archive puts something else around it.",
  generated_by: "scripts/fetch-weather.ts",
  extractor: NWS_EXTRACTOR_ID,
  entries,
};
writeJson(join(dir, "index.json"), out);
