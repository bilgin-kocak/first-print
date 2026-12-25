import { describe, expect, it } from "vitest";
import {
  day,
  jobs,
  labelName,
  monthDay,
  monthName,
  oneLine,
  periodName,
  ruleName,
  scaled,
  span,
  utc,
  xlm,
} from "../src/format";

describe("format", () => {
  it("writes times in UTC, from an ISO time or from the ledger's unix seconds", () => {
    const at = Date.parse("2026-10-29T23:30:00Z") / 1000;
    for (const t of ["2026-10-29T23:30:00Z", "2026-10-30T02:30:00+03:00", at, BigInt(at)]) {
      expect(utc(t)).toBe("Oct 29, 2026, 23:30 UTC");
      expect(day(t)).toBe("Oct 29, 2026");
      expect(monthDay(t)).toBe("Oct 29");
    }
  });

  it("counts down in the largest unit that says something", () => {
    expect(span(14.6 * 86_400)).toBe("14 days");
    expect(span(47 * 3_600)).toBe("47 hours");
    expect(span(3_600)).toBe("60 minutes");
    expect(span(30)).toBe("30 seconds");
    expect(span(1.5)).toBe("1 second");
  });

  it("keeps a date on one line", () => {
    expect(oneLine("Oct 29, 2026")).toBe("Oct\u00a029,\u00a02026");
  });

  it("writes scaled values and stroops", () => {
    expect(scaled("43", 1)).toBe("4.3");
    expect(scaled(-6n, 1)).toBe("-0.6");
    expect(scaled("147", 0)).toBe("147");
    expect(xlm("1000000000")).toBe("100");
    expect(xlm(15_000_000n)).toBe("1.5");
    expect(xlm(12_345_678_901_234_567n)).toBe("1,234,567,890.1234567");
  });

  it("writes jobs with their sign, and months by name", () => {
    expect(["147", "-13", 0n].map(jobs)).toEqual(["+147K", "−13K", "0K"]);
    expect(monthName(202506)).toBe("June 2025");
    expect(periodName(20263)).toBe("Q3 2026");
  });

  it("calls each version by its name, and one without a name by its label", () => {
    expect(labelName("SECOND")).toBe("Second estimate");
    expect(labelName("REPORT")).toBe("Final report");
    expect(labelName("FOURTH")).toBe("FOURTH");
  });

  it("names the policies the scripts record", () => {
    expect(ruleName("FirstPrint")).toBe("First print");
    expect(ruleName("Label(SECOND)")).toBe("Second estimate");
    expect(ruleName("AsOf(1797800000)")).toMatch(/^As of Dec 2\d, 2026, \d\d:\d\d UTC$/);
  });
});
