import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { extractLandfallReport, extractLandfallUpdate, formatPeriod, stormPeriod } from "../src";
import { pdfToPages } from "../src/extract";

const dir = join(__dirname, "../../../fixtures/storms");
const bulletin = readFileSync(join(dir, "TCUEP5.201510232328.txt"), "utf8");
const report = await pdfToPages(new Uint8Array(readFileSync(join(dir, "EP202015_Patricia.pdf"))));
const at = (iso: string) => Date.parse(iso) / 1000;
const storm = { ok: true, name: "PATRICIA", storm: "EP202015", period: 2015220 };

describe("a storm's two official pressures at landfall", () => {
  it("reads 920 mb from the bulletin of that evening", () => {
    expect(extractLandfallUpdate(bulletin)).toMatchObject({
      ...storm,
      label: "UPDATE",
      value: 920n,
      releasedAt: at("2015-10-23T23:25:00Z"),
    });
  });

  it("reads 932 mb from the report months later, out by the end of the day on its cover", () => {
    expect(extractLandfallReport(report)).toMatchObject({
      ...storm,
      label: "REPORT",
      value: 932n,
      releasedAt: at("2016-02-04T23:59:59Z"),
    });
  });
});

describe("extractLandfallUpdate refuses", () => {
  const pressure = "MINIMUM CENTRAL PRESSURE...920 MB...27.17 INCHES";
  it.each([
    [
      "another kind of bulletin",
      bulletin.replace("TROPICAL CYCLONE UPDATE", "ADVISORY NUMBER 16"),
      /isn't one Tropical Cyclone Update/,
    ],
    ["two bulletins in one file", bulletin + bulletin, /isn't one Tropical Cyclone Update/],
    [
      "a tropical storm",
      bulletin.replace(
        "HURRICANE PATRICIA TROPICAL CYCLONE",
        "TROPICAL STORM PATRICIA TROPICAL CYCLONE",
      ),
      /isn't one Tropical Cyclone Update/,
    ],
    ["no storm number", bulletin.replace("EP202015", ""), /name one storm/],
    ["a storm still at sea", bulletin.replace("made landfall", "is moving"), /report a landfall/],
    ["no pressure", bulletin.replace(pressure, ""), /one central pressure/],
    [
      "two pressures",
      bulletin.replace(pressure, `${pressure}\n${pressure}`),
      /one central pressure/,
    ],
    ["no time", bulletin.replace("625 PM CDT FRI OCT 23 2015", ""), /one time/],
    ["an unknown time zone", bulletin.replace("625 PM CDT", "625 PM XYZ"), /can't read the time/],
    [
      "an hour that doesn't exist",
      bulletin.replace("625 PM CDT", "1325 PM CDT"),
      /can't read the time/,
    ],
    [
      "a day that doesn't exist",
      bulletin.replace("FRI OCT 23 2015", "FRI FEB 30 2015"),
      /can't read the time/,
    ],
    ["a weekday that isn't that date's", bulletin.replace("FRI OCT", "SAT OCT"), /weekday/],
  ])("%s", (_name, text, reason) => {
    expect(extractLandfallUpdate(text)).toEqual({
      ok: false,
      reason: expect.stringMatching(reason),
    });
  });

  it("reads midnight and noon the way the bulletins write them", () => {
    const time = (t: string) => extractLandfallUpdate(bulletin.replace("625 PM CDT", t));
    expect(time("1205 AM CDT")).toMatchObject({ ok: true, releasedAt: at("2015-10-23T05:05:00Z") });
    expect(time("1205 PM CDT")).toMatchObject({ ok: true, releasedAt: at("2015-10-23T17:05:00Z") });
  });
});

describe("extractLandfallReport refuses", () => {
  const edit = (from: string | RegExp, to: string) => report.map((p) => p.replace(from, to));
  it.each([
    ["another document", ["ANNUAL REPORT"], /isn't the cover/],
    ["an empty file", [], /isn't the cover/],
    ["a cover without a date", edit("4 February 20161", ""), /one date/],
    ["a date that doesn't exist", edit("4 February 20161", "31 February 2016"), /one date/],
    [
      "no pressure at landfall in the text",
      edit(/pressure of 932 mb(\s)at landfall/, "pressure of 932 mb$1offshore"),
      /text doesn't give one/,
    ],
    [
      "a second pressure at landfall",
      [...report, "minimum central pressure of 930 mb at landfall"],
      /text doesn't give one/,
    ],
    [
      "no landfall in the table",
      edit("130 landfall near", "130 near"),
      /table doesn't have one landfall/,
    ],
    [
      "a table that disagrees with the text",
      edit("19.4 105.0 932 130 landfall", "19.4 105.0 930 130 landfall"),
      /says 932 mb and the table 930 mb/,
    ],
  ])("%s", (_name, pages, reason) => {
    expect(extractLandfallReport(pages)).toEqual({
      ok: false,
      reason: expect.stringMatching(reason),
    });
  });
});

describe("storm periods", () => {
  it("fit the contract's u32 and read back", () => {
    for (const s of ["AL012026", "EP202015", "CP022018"])
      expect(formatPeriod(stormPeriod(s))).toBe(s);
    expect(stormPeriod("CP999999")).toBeLessThan(2 ** 32);
  });

  it("refuse anything else", () => {
    for (const s of ["EP002015", "WP202015", "EP2015", "ep202015", ""])
      expect(() => stormPeriod(s)).toThrow(/bad storm number/);
    for (const p of [2015020, 2015420, 2015200])
      expect(() => formatPeriod(p)).toThrow(/bad storm period/);
  });
});
