import { describe, expect, it } from "vitest";
import { easternOffsetHours, isoSeconds, unixSeconds, utcDay } from "../src";

describe("isoSeconds and unixSeconds", () => {
  it("are each other's opposite", () => {
    expect(unixSeconds("2026-10-29T12:30:00Z")).toBe(1_793_277_000);
    expect(isoSeconds(1_793_277_000_000)).toBe("2026-10-29T12:30:00Z");
  });

  it.each(["2026-10-29T12:31:00.500Z", "soon", ""])("refuse %j", (iso) => {
    expect(() => unixSeconds(iso)).toThrow(`not a whole second: ${iso}`);
  });
});

describe("easternOffsetHours", () => {
  /** What the runtime's own time zone data says about noon in New York on that day. */
  const known = (at: number) => {
    const hour = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      hour: "numeric",
      hourCycle: "h23",
    }).format(at + 17 * 3_600_000);
    return 17 - Number(hour);
  };

  it("agrees with the time zone database on every day from 2007 to 2040", () => {
    const wrong: string[] = [];
    for (let at = Date.UTC(2007, 0, 1); at < Date.UTC(2041, 0, 1); at += 86_400_000) {
      const d = new Date(at);
      if (easternOffsetHours(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) !== known(at))
        wrong.push(d.toISOString().slice(0, 10));
    }
    expect(wrong).toEqual([]);
  });
});

describe("utcDay", () => {
  it("gives midnight of a date that exists", () => {
    expect(utcDay(2024, 1, 29)).toBe(Date.parse("2024-02-29T00:00:00Z"));
    expect(utcDay(2026, 11, 31)).toBe(Date.parse("2026-12-31T00:00:00Z"));
  });

  it.each([
    ["February 29 of a common year", 2026, 1, 29],
    ["day 0", 2026, 0, 0],
    ["January 1 of the next year, as day 366", 2026, 0, 366],
    ["a month after December", 2026, 12, 1],
    ["a month before January", 2026, -1, 1],
    ["a year of two digits", 26, 0, 1],
  ])("gives nothing for %s", (_what, year, month, day) => {
    expect(utcDay(year, month, day)).toBeUndefined();
  });
});
