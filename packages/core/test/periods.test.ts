import { describe, expect, it } from "vitest";
import { dayPeriod, formatPeriod, nextPeriod, periodDay, quarterPeriod, stormPeriod } from "../src";

describe("quarterPeriod", () => {
  it("numbers the four quarters of any year it can write", () => {
    expect([1, 2, 3, 4].map((q) => quarterPeriod(2026, q))).toEqual([20261, 20262, 20263, 20264]);
    expect([quarterPeriod(1900, 1), quarterPeriod(9999, 4)]).toEqual([19001, 99994]);
  });

  it("refuses anything else", () => {
    for (const quarter of [0, 5, 1.5, NaN])
      expect(() => quarterPeriod(2026, quarter)).toThrow(`bad quarter ${quarter}`);
    for (const year of [1899, 10_000, 2026.5, NaN])
      expect(() => quarterPeriod(year, 1)).toThrow(`bad year ${year}`);
  });
});

describe("nextPeriod", () => {
  it("counts quarters and months over the end of a year, as the feed contract does", () => {
    expect([20263, 20264, 202511, 202512].map(nextPeriod)).toEqual([20264, 20271, 202512, 202601]);
  });

  it("knows none after a storm", () => {
    expect(nextPeriod(2015220)).toBeUndefined();
  });
});

describe("stormPeriod", () => {
  it("fits the contract's u32 and reads back", () => {
    for (const s of ["AL012026", "EP202015", "CP022018"])
      expect(formatPeriod(stormPeriod(s))).toBe(s);
    expect(stormPeriod("CP999999")).toBeLessThan(2 ** 32);
  });

  it.each(["EP002015", "WP202015", "EP2015", "ep202015", "XEP202015", "EP2020155", ""])(
    "refuses %j",
    (storm) => {
      expect(() => stormPeriod(storm)).toThrow(`bad storm number ${storm}`);
    },
  );
});

describe("days", () => {
  it("are numbered by their date, and read back", () => {
    const day = Date.UTC(2026, 11, 29);
    expect(dayPeriod(day)).toBe(20261229);
    expect(periodDay(20261229)).toBe(day);
    expect(periodDay(20261232)).toBeUndefined();
  });
});

describe("formatPeriod", () => {
  it.each([
    [20261, "Q1 2026"],
    [20264, "Q4 2026"],
    [202501, "Jan 2025"],
    [202506, "Jun 2025"],
    [202612, "Dec 2026"],
    [20261229, "Dec 29, 2026"],
    [20280229, "Feb 29, 2028"],
  ])("names %i as %s", (period, name) => {
    expect(formatPeriod(period)).toBe(name);
  });

  it.each([
    ["no quarter", [20260, 20265], "bad period"],
    ["no month", [202500, 202513], "bad monthly period"],
    ["no storm", [2015020, 2015420, 2015200], "bad storm period"],
    ["no day", [20261200, 20261232, 20260229, 20261301], "bad daily period"],
    ["none of these lengths", [2026, 9_991, 102_026_010, 0, -1], "bad period"],
  ])("refuses a number with %s", (_what, periods, reason) => {
    for (const p of periods) expect(() => formatPeriod(p)).toThrow(`${reason} ${p}`);
  });
});
