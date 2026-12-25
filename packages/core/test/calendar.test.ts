import { describe, expect, it } from "vitest";
import { easternOffsetHours, utcDay } from "../src";

describe("easternOffsetHours", () => {
  /** What the runtime's own time zone data says about noon in New York on that day. */
  const known = (at: number) => {
    const hour = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hourCycle: "h23" }).format(at + 17 * 3_600_000);
    return 17 - Number(hour);
  };

  it("agrees with the time zone database on every day from 2007 to 2040", () => {
    const wrong: string[] = [];
    for (let at = Date.UTC(2007, 0, 1); at < Date.UTC(2041, 0, 1); at += 86_400_000) {
      const d = new Date(at);
      if (easternOffsetHours(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) !== known(at)) wrong.push(d.toISOString().slice(0, 10));
    }
    expect(wrong).toEqual([]);
  });
});

describe("utcDay", () => {
  it("gives midnight of a date that exists, and nothing for one that doesn't", () => {
    expect(utcDay(2024, 1, 29)).toBe(Date.parse("2024-02-29T00:00:00Z"));
    expect(utcDay(2026, 1, 29)).toBeUndefined();
    expect(utcDay(2026, 12, 1)).toBeUndefined();
    expect(utcDay(2026, -1, 1)).toBeUndefined();
    expect(utcDay(2026, 0, 0)).toBeUndefined();
  });
});
