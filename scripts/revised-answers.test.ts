import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { KalshiMarket } from "./market-evidence";
import {
  type Report,
  type RevisedAnswers,
  type SeriesAnswers,
  asked,
  checkReleases,
  jobsAdded,
  monthOf,
  parseVintages,
  quarterOf,
  toReports,
  toSeriesAnswers,
} from "./revised-answers";

const market = (over: Partial<KalshiMarket> = {}): KalshiMarket => ({
  ticker: "KXPAYROLLS-25JUN-T100000",
  event_ticker: "KXPAYROLLS-25JUN",
  title: "Will above 100000 jobs be added in June 2025?",
  status: "finalized",
  result: "yes",
  strike_type: "greater",
  floor_strike: 100000,
  expiration_value: "147,000",
  rules_primary: "",
  volume_fp: "10.50",
  close_time: "2025-07-03T12:25:00Z",
  settlement_ts: "2025-07-03T14:11:44Z",
  ...over,
});
const above = (n: number, result: string, over: Partial<KalshiMarket> = {}) =>
  market({
    ticker: `KXPAYROLLS-25JUN-T${n}`,
    title: `Will above ${n} jobs be added in June 2025?`,
    floor_strike: n,
    result,
    ...over,
  });
const growth = (over: Partial<KalshiMarket> = {}) =>
  market({
    ticker: "KXGDP-26OCT30-T4.0",
    event_ticker: "KXGDP-26OCT30",
    title: "Will **real GDP** increase by more than 4.0% in Q3 2026?",
    result: "no",
    floor_strike: 4,
    expiration_value: "3.4%",
    close_time: "2026-10-29T12:29:00Z",
    settlement_ts: "2026-10-29T15:18:23Z",
    ...over,
  });

const LEVELS = `observation_date,PAYEMS_20250703,PAYEMS_20250801,PAYEMS_20250905
2025-04-01,159433,159433,159433
2025-05-01,159577,159452,159452
2025-06-01,159724,159466,159439
2025-07-01,,159539,159518
2025-08-01,,,159540
`;
const DAYS = ["2025-07-03", "2025-08-01", "2025-09-05"];
const jobs = parseVintages(LEVELS, "PAYEMS", DAYS, monthOf).map(jobsAdded);

describe("past versions of a series", () => {
  it("reads one column per release day and leaves out what wasn't published yet", () => {
    expect(jobs.map((v) => [v.date, v.figures.get("2025-06"), v.figures.get("2025-08")])).toEqual([
      ["2025-07-03", "147000", undefined],
      ["2025-08-01", "14000", undefined],
      ["2025-09-05", "-13000", "22000"],
    ]);
    expect(jobs[0]!.figures.has("2025-04")).toBe(false);
  });

  it("names months and quarters", () => {
    expect([monthOf("2025-06-01"), quarterOf("2026-07-01"), quarterOf("2025-12-31")]).toEqual([
      "2025-06",
      "2026-Q3",
      "2025-Q4",
    ]);
  });

  it("refuses another series, another day and a cell that isn't a number", () => {
    expect(() => parseVintages(LEVELS, "UNRATE", DAYS, monthOf)).toThrow(/unexpected header/);
    expect(() => parseVintages(LEVELS, "PAYEMS", [...DAYS].reverse(), monthOf)).toThrow(
      /unexpected header/,
    );
    expect(() => parseVintages(LEVELS.replace("159577", "n/a"), "PAYEMS", DAYS, monthOf)).toThrow(
      /unexpected row/,
    );
  });

  it("refuses a list of release days with a gap", () => {
    expect(() => checkReleases(jobs, 1, "")).not.toThrow();
    expect(() => checkReleases([jobs[0]!, jobs[2]!], 1, "")).toThrow(
      /2025-07 is the newest figure on 0 release days, not 1/,
    );
    expect(() => checkReleases([jobs[0]!, jobs[2]!], 1, "2025-07")).not.toThrow();
    const gdp = (...newest: string[]) =>
      newest.map((q, i) => ({ date: `day ${i}`, figures: new Map([[q, "1.0"]]) }));
    expect(() =>
      checkReleases(
        gdp("2025-Q3", "2025-Q3", "2025-Q4", "2025-Q4", "2025-Q4", "2026-Q1"),
        3,
        "2025-Q3",
      ),
    ).not.toThrow();
    expect(() => checkReleases(gdp("2025-Q3", "2025-Q3", "2025-Q4"), 3, "")).toThrow(
      /2025-Q3 is the newest figure on 2 release days, not 3/,
    );
  });
});

describe("Kalshi's questions", () => {
  it("reads the period and the threshold from the title", () => {
    expect(asked(market())).toEqual({ period: "2025-06", above: "100000" });
    expect(asked(growth())).toEqual({ period: "2026-Q3", above: "4.0" });
    // The oldest titles don't name the quarter in full.
    const old = { floor_strike: undefined, close_time: "2024-04-25T12:25:00Z" };
    expect(
      asked(growth({ ...old, title: "Will **real GDP** increase by more than -0.5% in 1?" })),
    ).toEqual({ period: "2024-Q1", above: "-0.5" });
    expect(
      asked(
        growth({
          ...old,
          title: "Will real GDP increase by more than 6%?",
          close_time: "2022-01-27T13:25:00Z",
        }),
      ).period,
    ).toBe("2021-Q4");
  });

  it("refuses other titles, another threshold and another quarter", () => {
    expect(() => asked(market({ title: "Will unemployment be above 4%?" }))).toThrow(
      /asks something else/,
    );
    expect(() => asked(market({ title: "Will above 5 jobs be added in Smarch 2025?" }))).toThrow(
      /asks something else/,
    );
    expect(() => asked(market({ floor_strike: 90000 }))).toThrow(
      /has the threshold 90000, not 100000/,
    );
    expect(() =>
      asked(growth({ title: "Will **real GDP** increase by more than 4.0% in Q2 2026?" })),
    ).toThrow(/asks about Q2, but closed after 2026-Q3/);
  });
});

describe("toReports", () => {
  const [june] = toReports(
    [
      above(0, "yes"),
      above(150000, "no"),
      market(),
      market({ status: "active", result: "", event_ticker: "OPEN" }),
    ],
    jobs,
  );

  it("puts what was paid next to the next two estimates", () => {
    expect(june).toEqual({
      event: "KXPAYROLLS-25JUN",
      period: "2025-06",
      paid: { on: "2025-07-03", figure: "147000", official: true },
      later: [
        ["2025-08-01", "14000"],
        ["2025-09-05", "-13000"],
      ],
      questions: [
        ["150000", "no", "10.50"],
        ["100000", "yes", "10.50"],
        ["0", "yes", "10.50"],
      ],
      changed: ["100000", "0"],
    } satisfies Report);
  });

  it("uses the figure Kalshi settled on when nothing was published yet", () => {
    const vintages = [
      { date: "2025-12-23", figures: new Map([["2025-Q3", "4.3"]]) },
      { date: "2026-01-22", figures: new Map([["2025-Q3", "4.4"]]) },
    ];
    const early = growth({
      expiration_value: "3.8",
      close_time: "2025-10-30T12:29:00Z",
      settlement_ts: "2025-11-24T19:00:00Z",
      title: "Will **real GDP** increase by more than 4.0% in Q3 2025?",
    });
    const [r] = toReports([early], vintages);
    expect(r).toMatchObject({
      paid: { figure: "3.8", official: false },
      later: [
        ["2025-12-23", "4.3"],
        ["2026-01-22", "4.4"],
      ],
      changed: ["4.0"],
    });
    expect(() => toReports([{ ...early, expiration_value: "" }], vintages)).toThrow(
      /paid KXGDP-26OCT30 on ""/,
    );
  });

  it("refuses payouts it can't explain", () => {
    expect(() => toReports([above(150000, "yes")], jobs)).toThrow(
      /paid yes, which 147000 doesn't explain/,
    );
    expect(() => toReports([above(0, "")], jobs)).toThrow(/paid nobody/);
    expect(() =>
      toReports([market(), above(0, "yes", { settlement_ts: "2025-07-04T00:00:00Z" })], jobs),
    ).toThrow(/did not settle with the rest/);
    expect(() => toReports([market({ settlement_ts: "2025-08-02T00:00:00Z" })], jobs)).toThrow(
      /after a revision/,
    );
  });

  it("counts reports, questions and contracts that a later estimate followed", () => {
    const august = above(0, "yes", {
      event_ticker: "KXPAYROLLS-25AUG",
      title: "Will above 0 jobs be added in August 2025?",
      settlement_ts: "2025-09-05T14:00:00Z",
    });
    const s = toSeriesAnswers(
      { questions_url: "q", figures_url: "f" },
      toReports([august, above(0, "yes"), above(150000, "no")], jobs),
    );
    expect(s.reports.map((r) => r.period)).toEqual(["2025-06", "2025-08"]);
    expect(s.followed).toEqual({ reports: 1, questions: 2, contracts: "21.00" });
    expect(s.changed).toEqual({ reports: 1, questions: 1, contracts: "10.50" });
    expect(() => toSeriesAnswers({ questions_url: "q", figures_url: "f" }, [])).toThrow(
      /no settled questions at q/,
    );
  });
});

/** The counts on the page and in the README, worked out again from the committed rows. */
describe("fixtures/markets/revised-answers.json", () => {
  const file = JSON.parse(
    readFileSync(new URL("../fixtures/markets/revised-answers.json", import.meta.url), "utf8"),
  ) as RevisedAnswers;

  it.each(["jobs", "growth"] as const)("%s: the totals follow from the rows", (name) => {
    const s: SeriesAnswers = file[name];
    const followed = s.reports.filter((r) => r.later.length > 0);
    const flipped = (r: Report) =>
      r.questions.filter(([above, paid]) =>
        r.later.some(([, figure]) => (Number(figure) > Number(above) ? "yes" : "no") !== paid),
      );
    const sum = (rows: Report["questions"]) =>
      rows.reduce((t, q) => t + Math.round(Number(q[2]) * 100), 0) / 100;
    expect(s.followed).toEqual({
      reports: followed.length,
      questions: followed.flatMap((r) => r.questions).length,
      contracts: sum(followed.flatMap((r) => r.questions)).toFixed(2),
    });
    expect(s.changed).toEqual({
      reports: s.reports.filter((r) => flipped(r).length > 0).length,
      questions: s.reports.flatMap(flipped).length,
      contracts: sum(s.reports.flatMap(flipped)).toFixed(2),
    });
    for (const r of s.reports) {
      expect(r.changed).toEqual(flipped(r).map(([above]) => above));
      expect(r.later.every(([day]) => day > r.paid.on)).toBe(true);
    }
  });

  it("agrees with the jobs figures and the BEA documents in the other fixtures", () => {
    const june = file.jobs.reports.find((r) => r.period === "2025-06");
    expect([june?.paid.figure, ...(june?.later ?? []).map(([, f]) => f)]).toEqual([
      "147000",
      "14000",
      "-13000",
    ]);
    const q3 = file.growth.reports.find((r) => r.period === "2026-Q3");
    expect([q3?.paid.figure, q3?.later[0]?.[1]]).toEqual(["3.4", "4.3"]);
  });
});
