/**
 * Reading a recorded figure again. The committed documents stand where the agencies keep them, so
 * what our keys once put on the oracle has to come out again, and nothing else.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import type { Deployment } from "@first-print/chain";
import { bytesToHex, sha256Hex, utf8, type OfficialPosting } from "@first-print/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  RefusedError,
  deriveVintage,
  paths,
  readJson,
  repoRoot,
  type BeaIndexFile,
  type ParisDocument,
  type Pointer,
  type PostingsFile,
} from "../src/index";
import { FakeHorizon, HORIZON, postingRecord } from "./fake-horizon";

const root = repoRoot();
const where = { horizon: HORIZON, root };
const file = (...path: string[]) => new Uint8Array(readFileSync(join(root, ...path)));
const text = (...path: string[]) => new TextDecoder().decode(file(...path));
const { postings } = readJson<PostingsFile>(paths(root).postings);

/** Every committed document, at its address. */
const documents = new Map<string, Uint8Array>();
for (const e of readJson<BeaIndexFile>(join(root, "fixtures/bea/index.json")).entries)
  documents.set(e.url, file("fixtures/bea", e.file));
for (const kind of ["labor", "storms", "weather", "paris"]) {
  const { entries } = readJson<{ entries: Array<{ file: string; url: string }> }>(
    join(root, "fixtures", kind, "index.json"),
  );
  for (const e of entries) documents.set(e.url, file("fixtures", kind, e.file));
}

const alfred = (vintage: string, from = "2025-05-01") =>
  `https://alfred.stlouisfed.org/graph/alfredgraph.csv?id=PAYEMS&vintage_date=${vintage}&cosd=${from}`;
/** The archive's answer for `vintage`, with these months from May 2025 on. */
const levels = (vintage: string, ...rows: string[]) =>
  utf8([`observation_date,PAYEMS_${vintage.replaceAll("-", "")}`, ...rows, ""].join("\n"));
/** What the archive said the day before: the same, without the last month. */
for (const [eve, day] of [
  ["2025-07-02", "2025-07-03"],
  ["2025-07-31", "2025-08-01"],
  ["2025-09-04", "2025-09-05"],
  ["2026-02-10", "2026-02-11"],
] as const) {
  const rows = text("fixtures/labor", `payems-${day}.csv`).trim().split("\n").slice(1, -1);
  documents.set(alfred(eve), levels(eve, ...rows));
}
const NHC = "https://www.nhc.noaa.gov/archive/text";
/** The archive's page for one year's bulletins of one name. Each stands there twice. */
const folder = (...names: string[]) =>
  utf8(names.map((n) => `<a href="${n}">${n}</a> 1.3K`).join("\n"));
documents.set(`${NHC}/TCUEP5/2015/`, folder("TCUEP5.201510232328.txt"));
documents.set(`${NHC}/TCUAT3/2025/`, folder("TCUAT3.202510281701.txt"));
const iowa = (id: string) => `https://mesonet.agron.iastate.edu/api/1/nwstext/${id}`;
/** Iowa's archive answers at a new address, and the records keep the old one. */
const named = (url: string) =>
  url.replace("https://iem.weather.im/", "https://mesonet.agron.iastate.edu/");
/** Houston's table for July 2026, in which July 4 is no longer 99 °F but 95 °F. */
const TABLE = "202607131410-KHGX-CXUS54-CF6HOU";
/** The one of the day before, still without the correction: 94 °F of July 12 less, and 4 °F more. */
const uncorrected = text("fixtures/weather", `${TABLE}.txt`)
  .replace("KHGX 131410", "KHGX 121410")
  .replace(/^12 {2}94 .*\n/m, "")
  .replace(/^ 4 {2}95 /m, " 4  99 ")
  .replace(/^SM 1131 /m, "SM 1041 ");
documents.set(iowa(TABLE.replace("13141", "12141")), utf8(uncorrected));

/** Iowa's list of all bulletins of one name between two times: those that `pages` has. */
const LIST = /retrieve\.py\?pil=(\w{6})&sdate=([^&]+)&edate=([^&]+)&limit=999&fmt=text$/;
function listed(url: string): Uint8Array | undefined {
  const [, name, from, until] = LIST.exec(url) ?? [];
  if (!name) return undefined;
  const digits = (time: string) => time.replace(/\D/g, "").slice(0, 12);
  const found = [...pages].filter(([address]) => {
    const [, time, kind] = /nwstext\/(\d{12})-\w{4}-\w{6}-(\w{6})/.exec(address) ?? [];
    return kind === name && time! >= digits(from!) && time! < digits(until!);
  });
  return utf8(found.map(([, page]) => new TextDecoder().decode(page)).join("\u0001"));
}

let pages: Map<string, Uint8Array>;
let horizon: FakeHorizon;
const serve = (transactions = postings.map((p) => postingRecord(p))) => {
  horizon = new FakeHorizon(transactions);
  vi.stubGlobal(
    "fetch",
    horizon.fetch((url) => {
      const page = pages.get(named(url)) ?? listed(url);
      return page ? new Response(Buffer.from(page)) : new Response("", { status: 404 });
    }),
  );
};
beforeEach(() => {
  pages = new Map(documents);
  serve();
});
afterEach(() => vi.unstubAllGlobals());

const refusal = (v: Pointer) =>
  deriveVintage(v, where).then(
    (x) => expect.unreachable(`read ${x.value}`),
    (e: unknown) => {
      expect(e).toBeInstanceOf(RefusedError);
      return (e as Error).message;
    },
  );

describe("what the oracles on testnet hold is what the documents say", () => {
  const recorded = readdirSync(join(root, "deployments"))
    .filter((name) => name.startsWith("testnet") && name.endsWith(".json"))
    .flatMap((name) => readJson<Deployment>(join(root, "deployments", name)).vintages)
    .filter((v) => documents.has(v.source_url ?? ""));
  const seen = new Map(recorded.map((v) => [`${v.series} ${v.period} ${v.label}`, v]));

  it("every kind of figure is among them", () => {
    expect(new Set(recorded.map((v) => v.series)).size).toBe(8);
  });

  it.each([...seen])("%s", async (_name, v) => {
    const x = await deriveVintage(v, where);
    expect({
      value: String(x.value),
      released_at: Number(x.releasedAt),
      doc_sha256: bytesToHex(x.docSha256),
      tier: x.anchor.tier,
      label: x.label,
    }).toEqual({
      value: v.value,
      released_at: v.released_at,
      doc_sha256: v.doc_sha256,
      tier: v.tier,
      label: v.label,
    });
    const posting = postings.find((p) => p.tx_hash === v.commerce_tx);
    expect(bytesToHex(x.anchor.txHash)).toBe(posting?.tx_hash ?? "0".repeat(64));
  });
});

describe("a growth figure", () => {
  const url = "https://www.bea.gov/sites/default/files/2026-11/gdp3q26-2nd.pdf";
  const pdf = file("fixtures/bea/gdp3q26-2nd.pdf");
  const posting = postings.find((p) => p.memo_hex === sha256Hex(pdf))!;
  const second: Pointer = {
    series: "US_REAL_GDP_SAAR",
    period: 20263,
    label: "SECOND",
    source_url: url,
    commerce_tx: posting.tx_hash,
  };

  it("is read from our copy when BEA has another file or none", async () => {
    for (const change of [() => pages.set(url, utf8("%PDF-1.7 edited")), () => pages.delete(url)]) {
      change();
      expect(await deriveVintage(second, where)).toMatchObject({ value: 43n, label: "SECOND" });
    }
  });

  it("needs the government's own posting of this file's hash", async () => {
    const other = postings.find((p) => p.tx_hash !== posting.tx_hash)!;
    expect(await refusal({ ...second, commerce_tx: undefined })).toMatch(/names no posting/);
    // The posting of another release.
    expect(await refusal({ ...second, commerce_tx: other.tx_hash })).toMatch(/memo/);
    // A payment by somebody else with the same memo.
    const forged: OfficialPosting = { ...posting, tx_hash: "ab".repeat(32) };
    serve([postingRecord(forged, { tx: { source_account: "GSOMEBODY" } })]);
    expect(await refusal({ ...second, commerce_tx: forged.tx_hash })).toMatch(/official/);
  });

  it.each([
    ["another estimate", { label: "ADV" }, /it is SECOND of 20263/],
    ["another quarter", { period: 20262 }, /it is SECOND of 20263/],
    ["the series of another figure", { series: "US_GDP_2025Q3" }, /it is of US_REAL_GDP_SAAR/],
    [
      "another site",
      { source_url: "https://www.bea.gov.example.org/sites/default/files/2026-11/gdp3q26-2nd.pdf" },
      /not where BEA keeps/,
    ],
    ["a path that leads elsewhere", { source_url: `${url}?x=.pdf` }, /not where BEA keeps/],
  ])("isn't read as %s", async (_name, change, why) => {
    expect(await refusal({ ...second, ...change })).toMatch(why);
  });
});

describe("a jobs figure", () => {
  const rev1: Pointer = {
    series: "US_PAYEMS_CHG",
    period: 202506,
    label: "REV1",
    source_url: alfred("2025-08-01"),
  };
  const [may, june, july] = text("fixtures/labor/payems-2025-08-01.csv").split("\n").slice(1);

  it("isn't taken from a day on which nothing came out", async () => {
    // The archive answers for any day, with the levels of the last release.
    pages.set(alfred("2025-08-08"), levels("2025-08-08", may!, june!, july!));
    pages.set(alfred("2025-08-07"), levels("2025-08-07", may!, june!, july!));
    expect(await refusal({ ...rev1, source_url: alfred("2025-08-08") })).toMatch(
      /nothing new came out on 2025-08-08/,
    );
  });

  it("isn't taken from an answer for another day", async () => {
    pages.set(alfred("2025-08-01"), levels("2025-08-02", may!, june!, july!));
    expect(await refusal(rev1)).toMatch(/it is of 2025-08-02/);
    pages = new Map(documents).set(alfred("2025-07-31"), levels("2025-07-30", may!, june!));
    expect(await refusal(rev1)).toMatch(/2025-07-30 isn't the day before 2025-08-01/);
  });

  it("isn't guessed when the archive has something else in its place", async () => {
    pages.set(alfred("2025-08-01"), utf8("<html>maintenance</html>"));
    expect(await refusal(rev1)).toMatch(/unexpected header/);
    pages = new Map(documents).set(alfred("2025-07-31"), utf8("<html>maintenance</html>"));
    expect(await refusal(rev1)).toMatch(/unexpected header/);
  });

  it.each([
    ["the first figure", { label: "FIRST" }, /FIRST doesn't fit/],
    ["the benchmark", { label: "BENCH" }, /BENCH doesn't fit/],
    ["another month", { period: 202507 }, /not an address of the archive for this month/],
    [
      "one with more months than it needs",
      { source_url: alfred("2025-08-01", "2025-04-01") },
      /not an address of the archive for this month/,
    ],
    [
      "one from another series",
      { source_url: alfred("2025-08-01").replace("PAYEMS", "PAYNSA") },
      /not an address of the archive for this month/,
    ],
    [
      "one from another site",
      { source_url: alfred("2025-08-01").replace("alfred.stlouisfed.org", "example.org") },
      /not an address of the archive for this month/,
    ],
    ["one from no address", { source_url: "https://example.org/" }, /not where these documents/],
  ])("isn't read as %s", async (_name, change, why) => {
    expect(await refusal({ ...rev1, ...change })).toMatch(why);
  });
});

describe("a pressure at landfall and a day's high", () => {
  const storm: Pointer = {
    series: "NHC_LANDFALL_MB",
    period: 2015220,
    label: "UPDATE",
    source_url: "https://www.nhc.noaa.gov/archive/text/TCUEP5/2015/TCUEP5.201510232328.txt",
  };
  const high: Pointer = {
    series: "HOU_HIGH_TEMP_F",
    period: 20260704,
    label: "MORNING",
    source_url: iowa("202607050700-KHGX-CDUS44-CLIHOU"),
  };

  it.each([
    ["another storm", storm, { period: 2025113 }, /it is UPDATE of 2015220/],
    ["the final report", storm, { label: "REPORT" }, /it is UPDATE of 2015220/],
    [
      "one from another site",
      storm,
      { source_url: storm.source_url!.replace("www.nhc.noaa.gov", "example.org") },
      /not where these documents/,
    ],
    ["another day", high, { period: 20260705 }, /it is MORNING of 20260704/],
    ["the evening's", high, { label: "EVENING" }, /it is MORNING of 20260704/],
    [
      "another city's",
      high,
      { series: "NYC_HIGH_TEMP_F" },
      /isn't one daily climate report for NYC/,
    ],
    ["one from the day's list", high, { source_url: iowa("CLIHOU") }, /not where these documents/],
  ])("isn't read as %s", async (_name, v, change, why) => {
    expect(await refusal({ ...v, ...change })).toMatch(why);
  });

  it("isn't taken from a page with another text on it", async () => {
    pages.set(high.source_url!, documents.get(iowa("202607042127-KHGX-CDUS44-CLIHOU"))!);
    expect(await refusal({ ...high, label: "EVENING" })).toMatch(/it is another bulletin/);
    pages.set(high.source_url!, utf8("no bulletin at all"));
    expect(await refusal(high)).toMatch(/this isn't one bulletin/);
    pages.set(storm.source_url!, utf8("NO NEWS TODAY"));
    expect(await refusal(storm)).toMatch(/isn't one Tropical Cyclone Update/);
  });
});

describe("Paris's two numbers for a day", () => {
  const { entries } = readJson<{ entries: ParisDocument[] }>(
    join(root, "fixtures/paris/index.json"),
  );
  const pointer = ({ period, label, url }: ParisDocument): Pointer => ({
    series: "PAR_HIGH_TEMP_C",
    period,
    label,
    source_url: url,
  });
  const [, , reports, record] = entries.map(pointer) as [Pointer, Pointer, Pointer, Pointer];

  it.each(entries)("$period $label is read as it was recorded", async (d) => {
    const x = await deriveVintage(pointer(d), where);
    expect(String(x.value)).toBe(d.value);
    expect(bytesToHex(x.docSha256)).toBe(d.doc_sha256);
    expect(Number(x.releasedAt) * 1000).toBe(Date.parse(d.released_at));
  });

  it.each([
    ["the other day's list", reports, { period: 20260406 }, /isn't the list of that day/],
    ["a list as the record", reports, { label: "RECORD" }, /isn't the climate record/],
    ["the record as a list", record, { label: "REPORTS" }, /isn't the list of that day/],
    ["a day without a copy", record, { period: 20260416 }, /no copy of the edition with 20260416/],
    ["another version", record, { label: "FINAL" }, /isn't the climate record/],
    [
      "another airport",
      reports,
      { source_url: reports.source_url!.replace("LFPG", "LFPB") },
      /not where these documents are kept/,
    ],
    [
      "another year's file",
      record,
      { source_url: record.source_url!.replace("2025-2026", "2026-2027") },
      /isn't the climate record of that year/,
    ],
  ])("isn't read from %s", async (_name, v, change, why) => {
    expect(await refusal({ ...v, ...change })).toMatch(why);
  });

  it("takes the record's day from the next year's file when this one is gone", async () => {
    const file = pages.get(record.source_url!)!;
    pages.delete(record.source_url!);
    await expect(deriveVintage(record, where)).rejects.toThrow("HTTP 404");
    pages.set(record.source_url!.replace("2025-2026", "2026-2027"), file);
    expect(await deriveVintage(record, where)).toMatchObject({ value: 189n });
  });

  it("refuses the record once the service has another number for the day", async () => {
    const table = gunzipSync(pages.get(record.source_url!)!).toString("utf8");
    const changed = table.replace(
      /^(95527001;.*;20260415;.*;)8\.0(;1;.*;)18\.9(;1;)/m,
      "$19.0$219.9$3",
    );
    expect(changed).not.toBe(table);
    pages.set(record.source_url!, gzipSync(changed));
    expect(await refusal(record)).toMatch(/the line of 20260415 isn't our copy's/);
  });
});

describe("an agency's second document of the same kind", () => {
  const storm = (stamp: string): Pointer => ({
    series: "NHC_LANDFALL_MB",
    period: 2025113,
    label: "UPDATE",
    source_url: `${NHC}/TCUAT3/2025/TCUAT3.${stamp}.txt`,
  });
  const [JAMAICA, CUBA] = ["202510281701", "202510290710"] as const;
  const bulletin = text("fixtures/storms", `TCUAT3.${JAMAICA}.txt`);
  const listing = (...stamps: string[]) =>
    pages.set(`${NHC}/TCUAT3/2025/`, folder(...stamps.map((s) => `TCUAT3.${s}.txt`)));

  it("doesn't count when a storm comes ashore again", async () => {
    const again = bulletin
      .replace("100 PM EDT Tue Oct 28 2025", "310 AM EDT Wed Oct 29 2025")
      .replace("892 MB", "952 MB");
    pages.set(storm(CUBA).source_url!, utf8(again));
    listing(JAMAICA, CUBA);
    expect(await refusal(storm(CUBA))).toMatch(
      /TCUAT3.202510281701.txt reported a landfall before/,
    );
    expect(await deriveVintage(storm(JAMAICA), where)).toMatchObject({ value: 892n });
    // By itself it can be read, so the list is what tells.
    listing(CUBA);
    expect(await deriveVintage(storm(CUBA), where)).toMatchObject({ value: 952n });
  });

  it("can come after one about something else", async () => {
    pages.set(storm("202510281259").source_url!, utf8(bulletin.replace("made landfall", "moved")));
    listing("202510281259", JAMAICA);
    expect(await deriveVintage(storm(JAMAICA), where)).toMatchObject({ value: 892n });
  });

  const report = (id: string, label: string): Pointer => ({
    series: "HOU_HIGH_TEMP_F",
    period: 20260704,
    label,
    source_url: iowa(id),
  });
  const MORNING = "202607050700-KHGX-CDUS44-CLIHOU";

  it("doesn't count when a report is sent again", async () => {
    const again = text("fixtures/weather", `${MORNING}.txt`)
      .replace("KHGX 050700", "KHGX 050915")
      .replace("200 AM CDT", "415 AM CDT")
      .replace("MAXIMUM         99", "MAXIMUM         97")
      .replace("AVERAGE         89", "AVERAGE         88");
    const id = MORNING.replace("0700", "0915");
    pages.set(iowa(id), utf8(again));
    expect(await refusal(report(id, "MORNING"))).toMatch(/202607050700-\S+ came out before/);
    expect(await deriveVintage(report(MORNING, "MORNING"), where)).toMatchObject({ value: 99n });
    // A correction has the time of the report that it corrects.
    const letters = again.replace("KHGX 050915", "KHGX 050700 CCA").replace("415 AM", "200 AM");
    pages.set(iowa(`${MORNING}-CCA`), utf8(letters));
    expect(await refusal(report(`${MORNING}-CCA`, "MORNING"))).toMatch(/CLIHOU came out before/);
    expect(await deriveVintage(report(MORNING, "MORNING"), where)).toMatchObject({ value: 99n });
  });

  it("is a correction only if it is the first that gives another high", async () => {
    const day = (d: number) => TABLE.replace("13141", `${d}141`);
    const corrected = (d: number) => report(day(d), "CORRECTED");
    // July 11: a row less. July 14: a row more, and still 95 °F.
    const july11 = uncorrected
      .replace("KHGX 121410", "KHGX 111410")
      .replace(/^11 {2}91 .*\n/m, "")
      .replace(/^SM 1041 /m, "SM  950 ");
    const july14 = text("fixtures/weather", `${TABLE}.txt`)
      .replace("KHGX 131410", "KHGX 141410")
      .replace(/^(12 {2})94( .*\n)/m, "$&13  90$2")
      .replace(/^SM 1131 /m, "SM 1221 ");
    pages.set(iowa(day(11)), utf8(july11)).set(iowa(day(14)), utf8(july14));

    expect(await deriveVintage(corrected(13), where)).toMatchObject({ value: 95n });
    const why = /it isn't the first table with another high than those before it/;
    // None came before the first, the second says the same, and the last one says it again.
    for (const d of [11, 12, 14]) expect(await refusal(corrected(d))).toMatch(why);
  });

  it("can't be told from the first when the archive doesn't list them", async () => {
    listing();
    expect(await refusal(storm(JAMAICA))).toMatch(/the archive doesn't list it/);
    vi.stubGlobal(
      "fetch",
      horizon.fetch((url) => {
        const page = pages.get(named(url));
        return page ? new Response(Buffer.from(page)) : new Response("");
      }),
    );
    expect(await refusal(report(MORNING, "MORNING"))).toMatch(/the archive doesn't list it/);
  });
});

it("a record without a document, or of a series that nobody wrote a reader for, is refused", async () => {
  const v: Pointer = { series: "US_REAL_GDP_SAAR", period: 20263, label: "ADV" };
  expect(await refusal(v)).toMatch(/names no document/);
  expect(await refusal({ ...v, series: "UK_GDP", source_url: "https://ons.gov.uk/" })).toMatch(
    /no way to read UK_GDP/,
  );
});
