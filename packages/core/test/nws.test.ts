import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { STATIONS, bulletinText, extractCorrectedHigh, extractDailyHigh } from "../src";

const file = (name: string) =>
  readFileSync(join(__dirname, "../../../fixtures/weather", `${name}.txt`), "utf8");
const { NYC, HOU } = STATIONS;
const evening = file("202607042127-KHGX-CDUS44-CLIHOU");
const morning = file("202607050700-KHGX-CDUS44-CLIHOU");
const table = file("202607131410-KHGX-CXUS54-CF6HOU");
const newYork = file("202612270635-KOKX-CDUS41-CLINYC");
const at = (iso: string) => Date.parse(iso) / 1000;
const read = { ok: true, extractor: "nws-daily-high/1" };

describe("the three official highs of Houston's July 4, 2026", () => {
  it("are 98°F that evening", () => {
    expect(extractDailyHigh(evening, HOU)).toEqual({
      ...read,
      label: "EVENING",
      period: 20260704,
      value: 98n,
      releasedAt: at("2026-07-04T21:27:00Z"),
    });
  });

  it("99°F the next morning", () => {
    expect(extractDailyHigh(morning, HOU)).toEqual({
      ...read,
      label: "MORNING",
      period: 20260704,
      value: 99n,
      releasedAt: at("2026-07-05T07:00:00Z"),
    });
  });

  it("and 95°F in the month's table nine days later", () => {
    expect(extractCorrectedHigh(table, HOU, 20260704)).toEqual({
      ...read,
      label: "CORRECTED",
      period: 20260704,
      value: 95n,
      releasedAt: at("2026-07-13T14:10:00Z"),
    });
  });
});

describe("bulletinText", () => {
  it("is the same whatever an archive puts around the bulletin", () => {
    const text = bulletinText(newYork)!;
    expect(text).toMatch(/^CDUS41 KOKX 270635\nCLINYC\n/);
    const elsewhere = `\u0001\r\n000 \r\n${text.trimEnd().replaceAll("\n", "  \r\n")}\r\n\r\n`;
    expect(bulletinText(elsewhere)).toBe(text);
  });

  it("is nothing without a heading, or with two", () => {
    expect(bulletinText("CLINYC")).toBeUndefined();
    expect(bulletinText(newYork + newYork)).toBeUndefined();
  });
});

describe("extractDailyHigh", () => {
  /** Changes one place in the report. */
  const but = (from: string | RegExp, to: string) => {
    const changed = newYork.replace(from, to);
    expect(changed).not.toBe(newYork);
    return changed;
  };
  const value = (raw: string) => {
    const x = extractDailyHigh(raw, NYC);
    return x.ok ? x.value : x.reason;
  };

  it("reads a record, and temperatures below zero", () => {
    expect(value(but("MAXIMUM         47 ", "MAXIMUM         47R"))).toBe(47n);
    const cold = newYork
      .replace("MAXIMUM         47", "MAXIMUM         -2")
      .replace("MINIMUM         34", "MINIMUM         -9")
      .replace("AVERAGE         41", "AVERAGE         -5");
    expect(value(cold)).toBe(-2n);
  });

  it("takes the time that the report went out, which can be minutes from the one in its text", () => {
    const x = extractDailyHigh(but("KOKX 270635", "KOKX 270638 CCA"), NYC);
    expect(x).toMatchObject({ value: 47n, releasedAt: at("2026-12-27T06:38:00Z") });
  });

  it.each([
    ["another city's report", evening, /isn't one daily climate report for NYC/],
    ["the month's table", table, /isn't one daily climate report for NYC/],
    ["two reports in one file", newYork + newYork, /isn't one daily climate report/],
    ["another office", but("KOKX", "KPHI"), /isn't one daily climate report/],
    ["another station of the city", but("CENTRAL PARK NY", "LAGUARDIA NY"), /one summary for/],
    ["two summaries", but(/^(\.\.\.THE .*)$/m, "$1\n$1"), /one summary for/],
    ["no time", but("135 AM EST SUN DEC 27 2026", ""), /one time/],
    ["a time far from its heading's", but("KOKX 270635", "KOKX 270735"), /text another time/],
    ["a date that doesn't exist", but("DECEMBER 26 2026", "DECEMBER 36 2026"), /doesn't exist/],
    ["a report from two days before", but("DECEMBER 26 2026", "DECEMBER 25 2026"), /another day/],
    [
      "a day that wasn't over, called yesterday",
      but("CLIMATE NORMAL", "VALID TODAY AS OF 0400 PM LOCAL TIME.\nCLIMATE NORMAL"),
      /another day/,
    ],
    ["another day's table", but(/^ YESTERDAY/m, " TODAY"), /one table/],
    ["no table", but("TEMPERATURE (F)", "TEMPERATURE"), /one table/],
    ["a missing high", but("MAXIMUM         47", "MAXIMUM         MM"), /one high/],
    ["two highs", but(/^( *MAXIMUM .*)$/m, "$1\n$1"), /one high/],
    ["a high that was hit by a typo", but("MAXIMUM         47", "MAXIMUM         74"), /average/],
    ["no low to check it with", but("MINIMUM         34", "MINIMUM         MM"), /average/],
  ])("refuses %s", (_name, raw, reason) => {
    expect(value(raw)).toMatch(reason);
  });
});

describe("extractCorrectedHigh", () => {
  const but = (from: string | RegExp, to: string) => {
    const changed = table.replace(from, to);
    expect(changed).not.toBe(table);
    return changed;
  };

  it.each([
    ["a daily report", evening, 20260704, /isn't one month's table/],
    ["another station", table.replaceAll("HOBBY", "IAH"), 20260704, /isn't of HOUSTON/],
    ["two months in one table", but("JULY", "JUNE"), 20260704, /one month/],
    ["a table with a gap", but(/^ 3 .*\n/m, ""), 20260704, /gap/],
    ["a changed high", but(/^ 4 {2}95/m, " 4  99"), 20260704, /own sum/],
    ["a missing high", but(/^ 4 {2}95/m, " 4   M"), 20260704, /own sum/],
    ["no sum", but(/^SM /m, "   "), 20260704, /own sum/],
    ["a table from another day", but("KHGX 131410", "KHGX 141410"), 20260704, /day after/],
    ["a day that isn't in it", table, 20260713, /doesn't have 20260713/],
    ["another month's day", table, 20260604, /doesn't have 20260604/],
  ])("refuses %s", (_name, raw, period, reason) => {
    expect(extractCorrectedHigh(raw, HOU, period)).toEqual({
      ok: false,
      reason: expect.stringMatching(reason),
    });
  });
});
