import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { extractLandfallReport, extractLandfallUpdate } from "../src";
import { extractLandfall, pdfToPages } from "../src/extract";

const dir = join(__dirname, "../../../fixtures/storms");
const file = (name: string) => new Uint8Array(readFileSync(join(dir, name)));
const bulletin = readFileSync(join(dir, "TCUEP5.201510232328.txt"), "utf8");
const report = await pdfToPages(file("EP202015_Patricia.pdf"));
/** This one came ashore four times, and its bulletin isn't in capitals. */
const melissa = await pdfToPages(file("AL132025_Melissa.pdf"));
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

  it("tells the two files apart by their first bytes", async () => {
    expect(await extractLandfall(file("TCUEP5.201510232328.txt"))).toMatchObject({ value: 920n });
    expect(await extractLandfall(file("EP202015_Patricia.pdf"))).toMatchObject({ value: 932n });
  });

  it("takes the strongest of a storm's landfalls", async () => {
    const storm = { ok: true, name: "MELISSA", storm: "AL132025", period: 2025113 };
    expect(await extractLandfall(file("TCUAT3.202510281701.txt"))).toMatchObject({
      ...storm,
      label: "UPDATE",
      value: 892n,
      releasedAt: at("2025-10-28T17:00:00Z"),
    });
    expect(extractLandfallReport(melissa)).toMatchObject({
      ...storm,
      label: "REPORT",
      value: 897n,
      releasedAt: at("2026-05-19T23:59:59Z"),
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
    ["an hour after twelve", bulletin.replace("625 PM CDT", "1325 PM CDT"), /can't read the time/],
    ["an hour before one", bulletin.replace("625 PM CDT", "025 PM CDT"), /can't read the time/],
    ["a minute after 59", bulletin.replace("625 PM CDT", "660 PM CDT"), /can't read the time/],
    [
      "a day that doesn't exist",
      bulletin.replace("FRI OCT 23 2015", "FRI FEB 30 2015"),
      /can't read the time/,
    ],
    ["a weekday that isn't that date's", bulletin.replace("FRI OCT", "SAT OCT"), /weekday/],
    ["a title inside a line", bulletin.replace("HURRICANE PAT", "EX HURRICANE PAT"), /isn't one/],
    ["a time inside a line", bulletin.replace("625 PM CDT", "AT 625 PM CDT"), /one time/],
    ["a pressure inside a line", bulletin.replace(pressure, `${pressure} OR LESS`), /one central/],
  ])("%s", (_name, text, reason) => {
    expect(extractLandfallUpdate(text)).toEqual({
      ok: false,
      reason: expect.stringMatching(reason),
    });
  });

  it.each([
    ["1205 AM CDT", "2015-10-23T05:05:00Z"],
    ["1205 PM CDT", "2015-10-23T17:05:00Z"],
    ["100 AM CDT", "2015-10-23T06:00:00Z"],
    ["159 PM CDT", "2015-10-23T18:59:00Z"],
  ])("but reads %s the way the bulletins write it", (time, iso) => {
    expect(extractLandfallUpdate(bulletin.replace("625 PM CDT", time))).toMatchObject({
      ok: true,
      releasedAt: at(iso),
    });
  });
});

describe("extractLandfallReport refuses", () => {
  const edit = (from: string | RegExp, to: string) => report.map((p) => p.replace(from, to));

  it.each(["14 February 2016", "14 February 20161"])("but reads the cover date %j", (date) => {
    expect(extractLandfallReport(edit("4 February 20161", date))).toMatchObject({
      ok: true,
      releasedAt: at("2016-02-14T23:59:59Z"),
    });
  });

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
      /table doesn't have a landfall/,
    ],
    [
      "a table that disagrees with the text",
      edit("19.4 105.0 932 130 landfall", "19.4 105.0 930 130 landfall"),
      /says 932 mb and the table 930 mb/,
    ],
    [
      "a stronger landfall than the one in the text",
      melissa.map((p) => p.replace("972 80 Landfall", "890 80 Landfall")),
      /says 897 mb and the table 890 mb/,
    ],
  ])("%s", (_name, pages, reason) => {
    expect(extractLandfallReport(pages)).toEqual({
      ok: false,
      reason: expect.stringMatching(reason),
    });
  });
});
