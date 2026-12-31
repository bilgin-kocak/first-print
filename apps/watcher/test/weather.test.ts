import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DeploymentFile } from "@first-print/chain";
import type { FakeChain } from "@first-print/chain/testing";
import { STATIONS, iowaAnswers, iowaReport } from "@first-print/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  archiveUrl,
  confirmInArchive,
  dailyReports,
  forecastHigh,
  proposeDailyHigh,
  repoRoot,
} from "../src/index";
import { runOn } from "./fake-run";

const held = vi.hoisted(() => ({ chain: undefined as unknown as FakeChain }));
vi.mock("@first-print/chain", async (original) => {
  const actual = await original<typeof import("@first-print/chain")>();
  const { FakeChain } = await import("@first-print/chain/testing");
  held.chain = new FakeChain();
  return { ...actual, ...held.chain.functions(actual.ContractCallError) };
});

const { NYC } = STATIONS;
const DAY = 20261226;
const EVENING = "202612262135-KOKX-CDUS41-CLINYC";
const MORNING = "202612270635-KOKX-CDUS41-CLINYC";
const text = (id: string) =>
  readFileSync(join(repoRoot(), "fixtures/weather", `${id}.txt`), "utf8");
const inArchive = iowaReport;
const answersAt = (id: string) => iowaAnswers(iowaReport(id));
const LIST = "https://api.weather.gov/products/types/CLI/locations/NYC";
const FORECAST = "https://api.weather.gov/gridpoints/OKX/34,45/forecast";

/** Servers that have these pages, and 404 for any other. */
function serve(pages: Record<string, unknown>): string[] {
  const asked: string[] = [];
  vi.stubGlobal("fetch", async (url: string) => {
    asked.push(url);
    const page = pages[url];
    if (page === undefined) return new Response("", { status: 404 });
    return typeof page === "string" ? new Response(page) : Response.json(page);
  });
  return asked;
}
/** The weather service's list with these bulletins, newest first, and the bulletins. */
const service = (...bulletins: Array<[time: string, text: string]>) => ({
  [LIST]: {
    "@graph": bulletins
      .map(([issuanceTime], i) => ({
        "@id": `https://api.weather.gov/products/${i}`,
        issuanceTime,
      }))
      .reverse(),
  },
  ...Object.fromEntries(
    bulletins.map(([, productText], i) => [
      `https://api.weather.gov/products/${i}`,
      { productText: productText.replace(/^\S+/, "000").replaceAll("\n", " \n") },
    ]),
  ),
});
const evening: [string, string] = ["2026-12-26T21:35:00+00:00", text(EVENING)];
const morning: [string, string] = ["2026-12-27T06:35:00+00:00", text(MORNING)];

let lines: string[];
const log = (l: string) => lines.push(l);
beforeEach(() => {
  lines = [];
  held.chain.reset();
});
afterEach(() => vi.unstubAllGlobals());

describe("the reports on one day", () => {
  it("are the evening's and the next morning's, with their addresses in the archive", async () => {
    serve(service(evening, morning));
    const reports = await dailyReports(NYC, DAY, log);
    expect(reports.map((r) => [r.label, r.value, r.url])).toEqual([
      ["EVENING", 47n, inArchive(EVENING)],
      ["MORNING", 47n, inArchive(MORNING)],
    ]);
    expect(lines).toEqual([]);
  });

  it("are the first of their kind: a corrected copy later that evening doesn't count", async () => {
    const corrected = text(EVENING)
      .replace("KOKX 262135", "KOKX 262148 CCA")
      .replace("435 PM EST", "448 PM EST")
      .replace(/MAXIMUM {9}47/, "MAXIMUM         48");
    serve(service(evening, ["2026-12-26T21:48:00+00:00", corrected]));
    const reports = await dailyReports(NYC, DAY, log);
    expect(reports.map((r) => [r.label, r.value])).toEqual([["EVENING", 47n]]);
  });

  it("leave out one that can't be read, and say so", async () => {
    const unread = evening[1].replace(/MAXIMUM {9}47/, "MAXIMUM         MM");
    serve(service([evening[0], unread], morning));
    const reports = await dailyReports(NYC, DAY, log);
    expect(reports.map((r) => r.label)).toEqual(["MORNING"]);
    expect(lines).toEqual([expect.stringMatching(/products\/0: .+one high/)]);
  });

  it("aren't looked for in bulletins of other days", async () => {
    const asked = serve(service(evening, morning));
    expect(await dailyReports(NYC, 20261224, log)).toEqual([]);
    expect(asked).toEqual([LIST]);
  });
});

describe("the archive", () => {
  const report = async () => (await dailyReports(NYC, DAY, log))[0]!;

  it("confirms a report that it has in the same words", async () => {
    serve({ ...service(evening), [answersAt(EVENING)]: text(EVENING) });
    await expect(confirmInArchive(await report())).resolves.toBeUndefined();
  });

  it.each([
    ["other words", evening[1].replace("MAXIMUM         47", "MAXIMUM         48"), /another one/],
    ["no bulletin", "<html>", /this isn't one bulletin/],
  ])("refuses one that it has with %s", async (_what, page, reason) => {
    serve({ ...service(evening), [answersAt(EVENING)]: page });
    await expect(confirmInArchive(await report())).rejects.toThrow(reason);
  });

  it("refuses one that it doesn't have yet", async () => {
    serve(service(evening));
    await expect(confirmInArchive(await report())).rejects.toThrow("the archive doesn't have it");
  });

  it("isn't blamed when it is down", async () => {
    serve(service(evening));
    const r = await report();
    vi.stubGlobal("fetch", async () => new Response("", { status: 403 }));
    await expect(confirmInArchive(r)).rejects.toThrow("HTTP 403");
  });

  it("has a correction under its letters", () => {
    const at = Date.parse("2026-08-27T21:48:00Z") / 1000;
    expect(archiveUrl("CDUS41 KOKX 272148 CCA\nCLINYC\n", at)).toBe(
      inArchive("202608272148-KOKX-CDUS41-CLINYC-CCA"),
    );
    expect(() => archiveUrl("CLINYC\n", at)).toThrow("no name");
  });
});

describe("the forecast", () => {
  const period = (startTime: string, isDaytime: boolean, temperature: unknown, unit = "F") => ({
    startTime,
    isDaytime,
    temperature,
    temperatureUnit: unit,
  });
  const day = period("2026-12-29T06:00:00-05:00", true, 46);
  const night = period("2026-12-29T18:00:00-05:00", false, 30);
  const answer = (...periods: unknown[]) => {
    serve({ [FORECAST]: { properties: { periods } } });
    return forecastHigh(NYC, 20261229);
  };

  it("is that day's high, not the night's low", async () => {
    expect(await answer(period("2026-12-28T06:00:00-05:00", true, 49), day, night)).toBe(46n);
  });

  it.each([
    ["no such day", [night]],
    ["the day twice", [day, day]],
    ["degrees Celsius", [period("2026-12-29T06:00:00-05:00", true, 8, "C")]],
    ["no number", [period("2026-12-29T06:00:00-05:00", true, null)]],
  ])("is refused with %s", async (_what, periods) => {
    await expect(answer(...periods)).rejects.toThrow("doesn't give one high for 2026-12-29");
  });
});

describe("a report on the oracle", () => {
  let dir: string;
  beforeEach(() => (dir = mkdtempSync(join(tmpdir(), "fp-weather-"))));
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("is attested-only and links to the archive", async () => {
    serve(service(evening));
    const [report] = await dailyReports(NYC, DAY, log);
    const path = join(dir, "weather.json");
    await proposeDailyHigh(runOn(path, log), NYC.series, report!);
    expect(DeploymentFile.load(path).data.vintages).toEqual([
      expect.objectContaining({
        series: "NYC_HIGH_TEMP_F",
        period: DAY,
        label: "EVENING",
        value: "47",
        released_at: Date.parse("2026-12-26T21:35:00Z") / 1000,
        doc_sha256: report!.docSha256,
        tier: "AttestedOnly",
        source_url: inArchive(EVENING),
      }),
    ]);
  });
});
