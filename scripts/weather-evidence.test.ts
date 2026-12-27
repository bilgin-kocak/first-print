import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { PolymarketEvent } from "./market-evidence";
import {
  CITIES,
  type CorrectedDay,
  type Day,
  type HighMarket,
  changedByMorning,
  changedLater,
  daysBetween,
  eventTicker,
  inRange,
  paidAnother,
  paidOn,
  recordedHighs,
  reportsByDay,
  toWeatherEvidence,
} from "./weather-evidence";

const HOUSTON = CITIES.find((c) => c.code === "HOU")!;
const report = (file: string) =>
  readFileSync(new URL(`../fixtures/weather/${file}`, import.meta.url), "latin1");
const evening = report("202607042127-KHGX-CDUS44-CLIHOU.txt");
const morning = report("202607050700-KHGX-CDUS44-CLIHOU.txt");

describe("the reports of one download", () => {
  it("give a day's last high of the evening and its first of the next morning", () => {
    const earlier = evening
      .replace("042127", "042027")
      .replace(/^\d+ PM CDT/m, "327 PM CDT")
      .replace(/( MAXIMUM +)98/, "$193")
      .replace(/( AVERAGE +)\d+/, (_, a: string) => `${a}86`);
    const again = morning
      .replace("050700", "050900")
      .replace("200 AM CDT", "400 AM CDT")
      .replace(/( MAXIMUM +)99/, "$197")
      .replace(/( AVERAGE +)\d+/, (_, a: string) => `${a}87`);
    expect(reportsByDay(earlier, HOUSTON).get(20260704)).toMatchObject({ evening: 93 });
    const all = ["not a bulletin", again, evening, earlier, morning].join("\u0001");
    expect(reportsByDay(all, HOUSTON)).toEqual(
      new Map([[20260704, { period: 20260704, evening: 98, morning: 99 }]]),
    );
  });

  it("count the ones of offices that say the same in fewer words", () => {
    const short = evening.replace("VALID TODAY AS OF", "VALID AS OF");
    expect(short).not.toBe(evening);
    expect(reportsByDay(short, HOUSTON)).toEqual(
      new Map([[20260704, { period: 20260704, evening: 98 }]]),
    );
    // A report on the day before doesn't become one on the day so far.
    const other = morning.replace(/^CLIMATE NORMAL/m, "VALID AS OF 0400 PM LOCAL TIME.\n$&");
    expect(other).not.toBe(morning);
    expect(reportsByDay(other, HOUSTON).size).toBe(0);
  });

  it("leave out one that says something else than it should", () => {
    const broken = morning.replace("HOUSTON/HOBBY AIRPORT CLIMATE", "HOUSTON CLIMATE");
    expect(reportsByDay(broken, HOUSTON).size).toBe(0);
  });
});

describe("the days between two dates", () => {
  const reports = new Map<number, Day>([
    [20260703, { period: 20260703, evening: 97, morning: 97 }],
    [20260704, { period: 20260704, evening: 98, morning: 99 }],
  ]);
  const record = recordedHighs([
    ["2026-07-03", "97"],
    ["2026-07-04", "95"],
    ["2026-07-05", "M"],
  ]);

  it("have what the reports and the record say of them, or nothing", () => {
    expect(daysBetween(reports, record, 20260703, 20260705)).toEqual([
      { period: 20260703, evening: 97, morning: 97, record: 97 },
      { period: 20260704, evening: 98, morning: 99, record: 95 },
      { period: 20260705, record: undefined },
    ]);
  });

  it("count as changed only where both figures are known", () => {
    const days = daysBetween(reports, record, 20260703, 20260705);
    expect(days.map(changedByMorning)).toEqual([false, true, false]);
    expect(days.map(changedLater)).toEqual([false, true, false]);
  });
});

const range = (yes_sub_title: string, result: string): HighMarket =>
  ({ yes_sub_title, result, status: "finalized", volume_fp: "10.00" }) as HighMarket;
const markets = [
  range("94° or below", "no"),
  range("95° to 96°", "no"),
  range("97° to 98°", "no"),
  range("99° to 100°", "yes"),
  range("101° or above", "no"),
];
const event = { source_url: "k", event: "KXHIGHTHOU-26JUL04", markets };

describe("what Kalshi paid on a corrected day", () => {
  it("is found by the day's name", () => {
    expect(eventTicker("KXHIGHTHOU", 20260704)).toBe("KXHIGHTHOU-26JUL04");
  });

  it.each([
    ["94° or below", 94, true],
    ["94° or below", 95, false],
    ["95° to 96°", 95, true],
    ["95° to 96°", 97, false],
    ["101° or above", 101, true],
    ["-3° to -2°", -3, true],
  ])("reads the range %s: %i is in it, %s", (name, high, is) => {
    expect(inRange(name, high)).toBe(is);
  });

  it("refuses a range in other words", () => {
    expect(() => inRange("about 95°", 95)).toThrow("isn't a range");
  });

  it("stands next to the range of the record", () => {
    expect(paidOn(event, 95)).toEqual({
      source_url: "k",
      event: "KXHIGHTHOU-26JUL04",
      contracts: "50.00",
      paid: "99° to 100°",
      record_is_in: "95° to 96°",
    });
  });

  it("is refused unless one range was paid and one holds the record", () => {
    const none = markets.map((m) => ({ ...m, result: "no" }));
    expect(() => paidOn({ ...event, markets: none }, 95)).toThrow("0 ranges paid");
    expect(() => paidOn({ ...event, markets: markets.slice(2) }, 95)).toThrow("is in 0");
  });
});

describe("the whole of it", () => {
  const SENTENCE =
    "Changes to observations within this market's timeframe will be considered until the first datapoint for the following date has been published, after which any alterations will not be considered.";
  const poly = (over: Partial<PolymarketEvent> = {}) =>
    ({
      slug: "highest-temperature-in-nyc",
      closed: true,
      volume: 1000.4,
      markets: [{ description: `Resolves to the range. ${SENTENCE}` }],
      ...over,
    }) as PolymarketEvent;
  const series = (category: string, volume_fp: string) => ({
    ticker: "T",
    category,
    contract_terms_url: "t",
    volume_fp,
  });
  const corrected: CorrectedDay[] = [
    {
      city: "Houston",
      period: 20260704,
      evening: 98,
      morning: 99,
      record: 95,
      kalshi: paidOn(event, 95),
    },
  ];
  const from = (events: PolymarketEvent[]) => ({
    kalshi: {
      source_url: "k",
      series: [series("Climate and Weather", "10.60"), series("Sports", "99.00")],
    },
    polymarket: { source_url: "p", from: "2026-12-01", to: "2026-12-02", events },
    highs: { reports_url: "r", record_url: "a", from: "2026-07-04", to: "2026-07-05" },
    cities: [
      {
        name: "Houston",
        days: [
          { period: 20260704, evening: 98, morning: 99, record: 95 },
          { period: 20260705, morning: 96, record: 96 },
        ],
      },
    ],
    corrected,
  });

  it("adds up the markets on the weather and counts the days that changed", () => {
    const x = toWeatherEvidence(
      from([poly(), poly({ markets: [{ description: "Resolves to the range." }] as never })]),
      "2026-12-27T00:00:00Z",
    );
    expect(x.kalshi).toEqual({ source_url: "k", series: 1, contracts: 11 });
    expect(x.polymarket).toMatchObject({
      events: 2,
      volume_usd: 2001,
      with_sentence: 1,
      sentence: SENTENCE,
    });
    expect(x.highs).toMatchObject({
      days: 1,
      changed_by_morning: 1,
      recorded: 2,
      changed_later: 1,
      cities: [["Houston", 1, 1, 1]],
    });
    expect(x.corrected.map(paidAnother)).toEqual([true]);
  });

  it("refuses an event that is still open, and events without the sentence", () => {
    expect(() => toWeatherEvidence(from([poly({ closed: false })]), "")).toThrow("still open");
    const silent = poly({ markets: [{ description: "Resolves." }] as never });
    expect(() => toWeatherEvidence(from([silent]), "")).toThrow("no rule on later corrections");
    expect(() => toWeatherEvidence(from([]), "")).toThrow("no markets on the weather");
  });
});
