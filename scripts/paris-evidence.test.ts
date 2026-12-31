import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  BEGINS,
  compareDays,
  paidDay,
  quoted,
  reportedHighs,
  type ParisEvent,
  type ParisEvidence,
} from "./paris-evidence";

const fixtures = resolve(__dirname, "../fixtures");
const recorded = JSON.parse(
  readFileSync(join(fixtures, "markets/paris.json"), "utf8"),
) as ParisEvidence;
const table = gunzipSync(
  readFileSync(join(fixtures, "paris/Q_95_latest-2025-2026_RR-T-Vent.csv.gz")),
).toString("utf8");

/** A report every half hour from 6:00 UTC on, with these degrees. */
function reports(date: string, degrees: number[]): string[] {
  const from = Date.parse(`${date}T06:00:00Z`);
  return degrees.map((d, i) => {
    const at = new Date(from + i * 1_800_000).toISOString();
    const [day, time] = [at.slice(0, 10), at.slice(11, 16)];
    const shown = `${d < 0 ? "M" : ""}${String(Math.abs(d)).padStart(2, "0")}`;
    return `LFPG,${day} ${time},LFPG ${day.slice(8)}${time.replace(":", "")}Z CAVOK ${shown}/00 Q1020`;
  });
}
const csv = (...lines: string[][]) => ["station,valid,metar", ...lines.flat(), ""].join("\n");
const day = (usual: number, peak = usual) =>
  Array.from({ length: 48 }, (_, i) => (i === 27 ? peak : usual));

describe("the airport's reports of many days", () => {
  it("give a high for each day from 6:00 to 6:00 UTC", () => {
    const text = csv(reports("2026-04-14", day(9, 18)), reports("2026-04-15", day(-3)));
    expect([...reportedHighs(text)]).toEqual([
      [20260414, 18],
      [20260415, -3],
    ]);
  });

  it("give a high for each day in Paris too, but not for one of 23 hours", () => {
    // The warmest report is the one of 23:30 in Paris on April 14, half past nine in the evening
    // in UTC. On March 29 the clocks went forward.
    const spring = [28, 29, 30].map((d) => reports(`2026-03-${d}`, day(4)));
    const april = [13, 14, 15].map((d) => {
      const warm = day(9).with(31, d);
      return reports(`2026-04-${d}`, warm);
    });
    const highs = reportedHighs(csv(...spring, ...april), BEGINS.calendar);
    expect([...highs]).toEqual([
      [20260330, 4],
      [20260414, 14],
      [20260415, 15],
    ]);
  });

  it("give none for a day with a gap, or with a report that can't be read", () => {
    const gap = reports("2026-04-14", day(9)).toSpliced(30, 1);
    const [first, ...rest] = reports("2026-04-15", day(9));
    const text = csv(
      gap,
      [first!.replace("09/00", "/////"), ...rest],
      reports("2026-04-16", day(7)),
    );
    expect([...reportedHighs(text)]).toEqual([[20260416, 7]]);
  });

  it("are set against the record of the same days", () => {
    // The record has 18.1, 18.9 and 18.8 °C.
    const highs = new Map([
      [20260414, 18],
      [20260415, 22],
      [20260416, 18],
      [19990101, 5],
    ]);
    expect(compareDays(highs, table)).toEqual({
      from: 20260414,
      to: 20260416,
      days: 3,
      same: 1,
      one_apart: 1,
      further_apart: [{ period: 20260415, reports: 22, record: 18.9 }],
      others_within: 0.8,
    });
  });
});

describe("what a bet paid on", () => {
  const event: ParisEvent = {
    slug: "highest-temperature-in-paris-on-april-15-2026",
    title: "Highest temperature in Paris on April 15?",
    description: `The highest temperature at the Charles de Gaulle Airport Station. ${recorded.polymarket.sentence}`,
    closed: true,
    closedTime: "2026-04-16T05:32:20Z",
    volume: 590527.37,
    markets: [
      ["18°C", '["0", "1"]', "2026-04-16 05:32:19+00"],
      ["22°C", '["1", "0"]', "2026-04-16 00:04:34+00"],
    ].map(([groupItemTitle, outcomePrices, closedTime]) => ({
      question: "",
      outcomes: '["Yes", "No"]',
      groupItemTitle: groupItemTitle!,
      outcomePrices: outcomePrices!,
      closedTime: closedTime!,
    })),
  };
  const [lost, won] = event.markets;

  it("is the one degree that won", () => {
    expect(paidDay(20260415, "https://example.org", event)).toEqual({
      period: 20260415,
      url: "https://example.org",
      title: event.title,
      volume_usd: 590527,
      paid: 22,
      paid_at: "2026-04-16T00:04:34Z",
    });
  });

  it.each([
    ["it is still open", { closed: false }, "is still open"],
    ["its rules say something else", { description: "Charles de Gaulle" }, "has other rules"],
    ["nothing won", { markets: [lost!] }, "didn't pay on one degree"],
    ["two degrees won", { markets: [won!, won!] }, "didn't pay on one degree"],
    [
      "a range won",
      { markets: [{ ...won!, groupItemTitle: "22°C or higher" }] },
      "didn't pay on one degree",
    ],
  ])("is refused when %s", (_when, change, why) => {
    expect(() => paidDay(20260415, "", { ...event, ...change })).toThrow(why);
  });
});

describe("the recorded evidence", () => {
  it("has all of the days by the calendar, and fewer that agree", () => {
    const { calendar: c, same } = recorded.compared;
    expect(c.same + c.one_apart + c.further_apart.length).toBe(c.days);
    expect(c.same).toBeLessThan(same);
  });

  it("has the two days further apart than any other", () => {
    const { days, same, one_apart, further_apart, others_within } = recorded.compared;
    expect(same + one_apart + further_apart.length).toBe(days);
    // Rounding can hide half a degree more than the one that it shows.
    expect(others_within).toBeLessThanOrEqual(1.5);
    expect(further_apart.map((d) => d.period)).toEqual(
      recorded.polymarket.days.map((d) => d.period),
    );
    expect(further_apart.map((d) => d.reports)).toEqual(
      recorded.polymarket.days.map((d) => d.paid),
    );
  });

  it("only quotes what a page says", () => {
    const [q] = recorded.press;
    expect(quoted(q!, `<p>${q!.quote}</p>`)).toBe(q);
    expect(() => quoted(q!, "<p>Nothing happened.</p>")).toThrow("doesn't say");
  });
});
