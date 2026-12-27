import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DeploymentFile, type Deployment, type MarketRecord } from "@first-print/chain";
import { FetchError, RefusedError, repoRoot } from "@first-print/watcher";
import { runOn } from "@first-print/watcher/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CITY,
  beginsAt,
  dayMarkets,
  daysToOpen,
  dueReports,
  loadSeason,
  plannedHigh,
  weatherFile,
  weatherPass,
  type WeatherSteps,
} from "./weather";

const season = { first: "2026-12-26", last: "2027-01-31" };
const at = (iso: string) => Date.parse(iso);

/** What the file has once a day's two markets are open with our stakes. */
const opened = (period: number, over: Partial<MarketRecord> = {}): MarketRecord[] =>
  dayMarkets(period, 49n).map(
    (s, id) =>
      ({
        name: s.name,
        id,
        series: s.series,
        period,
        betting_closes_at: Number(s.bettingClosesAt),
        bets: [{ side: "Yes" }, { side: "No" }],
        claims: [],
        ...over,
      }) as unknown as MarketRecord,
  );
const REFUNDED = { settle: { state: '{"tag":"Void"}', answer: "" }, bets: [] };
const recorded = (...keys: Array<[number, string]>) =>
  keys.map(([period, label]) => ({ series: CITY.series, period, label }));
const deployment = (markets: MarketRecord[], vintages: unknown[] = []) =>
  ({ markets, vintages }) as unknown as Deployment;

describe("the committed season", () => {
  it("ends after it begins", () => {
    const { first, last } = loadSeason(repoRoot());
    expect(at(first)).toBeLessThan(at(last));
  });
});

describe("the reports that are due", () => {
  const due = (now: string, ...keys: Array<[number, string]>) =>
    dueReports(deployment([], recorded(...keys)), season, at(now)).map(
      (v) => `${v.period} ${v.label}`,
    );

  it("are a day's first one from the afternoon on, and the second once the day is over", () => {
    expect(due("2026-12-26T19:59:59Z")).toEqual([]);
    expect(due("2026-12-26T20:00:00Z")).toEqual(["20261226 EVENING"]);
    expect(due("2026-12-27T04:59:59Z", [20261226, "EVENING"])).toEqual([]);
    expect(due("2026-12-27T05:00:00Z", [20261226, "EVENING"])).toEqual(["20261226 MORNING"]);
  });

  it("come oldest first, and only for the last six days", () => {
    expect(due("2026-12-27T21:00:00Z")).toEqual([
      "20261226 EVENING",
      "20261226 MORNING",
      "20261227 EVENING",
    ]);
    expect(due("2027-01-10T12:00:00Z")[0]).toBe("20270104 EVENING");
  });

  it("end with the season", () => {
    expect(due("2027-02-03T12:00:00Z").at(-1)).toBe("20270131 MORNING");
    expect(due("2027-02-20T12:00:00Z")).toEqual([]);
  });

  it("have one again that was thrown out after a challenge", () => {
    const thrownOut = { ...recorded([20261226, "EVENING"])[0]!, voided_tx: "t" };
    const d = deployment([], [thrownOut]);
    expect(dueReports(d, season, at("2026-12-26T22:00:00Z"))).toHaveLength(1);
  });
});

describe("a day's markets", () => {
  const [first, revised] = dayMarkets(20261229, 46n);

  it("ask the same with the forecast as the line, one per rule", () => {
    const { name: n1, policy: p1, ...rest1 } = first!;
    const { name: n2, policy: p2, ...rest2 } = revised!;
    expect(rest1).toEqual(rest2);
    expect(rest1).toMatchObject({
      question: "Will New York be warmer than 46°F on December 29, 2026?",
      cmp: "Gt",
      threshold: 46n,
      scale: 0,
      period: 20261229,
    });
    expect([n1, n2]).toEqual(["nyc-high-2026-12-29-first", "nyc-high-2026-12-29-revised"]);
    expect([p1.tag, p2]).toEqual(["FirstPrint", { tag: "Label", values: ["MORNING"] }]);
  });

  it("end betting when the day begins in New York, and refund after three days", () => {
    const iso = (s: bigint) => new Date(Number(s) * 1000).toISOString();
    expect(iso(first!.bettingClosesAt)).toBe("2026-12-29T05:00:00.000Z");
    expect(iso(first!.resolveBy)).toBe("2027-01-01T05:00:00.000Z");
    expect(beginsAt(20260704)).toBe(at("2026-07-04T05:00:00Z"));
  });
});

describe("the days to open", () => {
  const open = (now: string, markets: MarketRecord[] = []) =>
    daysToOpen(deployment(markets), season, at(now));

  it("are the next two that still have an hour of betting", () => {
    expect(open("2026-12-28T04:00:00Z")).toEqual([20261228, 20261229]);
    expect(open("2026-12-28T04:00:01Z")).toEqual([20261229, 20261230]);
    expect(open("2026-12-28T23:00:00Z")).toEqual([20261229, 20261230]);
  });

  it("are left out once both markets have our stakes", () => {
    const now = "2026-12-28T12:00:00Z";
    expect(open(now, opened(20261229))).toEqual([20261230]);
    expect(open(now, opened(20261229).slice(0, 1))).toEqual([20261229, 20261230]);
    const half = opened(20261229, { bets: [] });
    expect(open(now, half)).toEqual([20261229, 20261230]);
  });

  it("end with the season", () => {
    expect(open("2027-01-30T12:00:00Z")).toEqual([20270131]);
    expect(open("2027-01-31T12:00:00Z")).toEqual([]);
  });
});

describe("one pass", () => {
  const steps = (over: Partial<WeatherSteps> = {}) => ({
    record: vi.fn(over.record ?? (async () => {})),
    settle: vi.fn(over.settle ?? (async () => {})),
    open: vi.fn(over.open ?? (async () => {})),
    disputed: vi.fn(over.disputed ?? (async () => [])),
    log: vi.fn((_: string) => {}),
  });
  const failure = (pass: Promise<void>) =>
    pass.then(
      () => "ok",
      (e: AggregateError) => e.errors.map((x: Error) => x.message),
    );
  /** The reports of the 26th are out, and the markets on the 27th no longer take bets. */
  const now = at("2026-12-27T12:00:00Z");
  const waiting = deployment([...opened(20261226), ...opened(20261228)]);

  it("records each day's reports, settles what has closed, and opens the next days", async () => {
    const s = steps();
    await weatherPass(waiting, season, now, s);
    expect(s.record.mock.calls).toEqual([[20261226, ["EVENING", "MORNING"]]]);
    expect(s.settle.mock.calls[0]![0].map((m) => m.period)).toEqual([20261226, 20261226]);
    expect(s.open.mock.calls).toEqual([[20261229]]);
    expect(s.disputed.mock.calls[0]![0]).toHaveLength(2);
  });

  it("leaves closed markets alone and says when no report is waiting", async () => {
    const s = steps();
    const done = recorded([20261226, "EVENING"], [20261226, "MORNING"]);
    await weatherPass(deployment(opened(20261226, REFUNDED), done), season, now, s);
    expect(s.settle.mock.calls[0]![0]).toEqual([]);
    expect(s.log).toHaveBeenCalledWith("no report is waiting to be recorded");
  });

  it("goes on without a report or a forecast that isn't there yet", async () => {
    const s = steps({
      record: async () => {
        throw new RefusedError("not listed yet");
      },
      open: async () => {
        throw new FetchError("https://api.test", "no answer");
      },
    });
    expect(await failure(weatherPass(waiting, season, now, s))).toBe("ok");
    expect(s.settle).toHaveBeenCalledOnce();
    expect(s.log.mock.calls.flat()).toEqual([
      "20261226 not recorded: refused: not listed yet",
      "20261229 not opened: no answer",
    ]);
  });

  it("fails over anything else, after the rest is done", async () => {
    const fail = (what: string) => async () => {
      throw new Error(what);
    };
    const s = steps({
      record: fail("record"),
      settle: fail("settle"),
      open: fail("open"),
      disputed: async () => [{ series: CITY.series, period: 20261226, label: "EVENING" }],
    });
    expect(await failure(weatherPass(waiting, season, now, s))).toEqual([
      "record",
      "settle",
      "open",
      "challenged: NYC_HIGH_TEMP_F 20261226 EVENING",
    ]);
    const blind = steps({ disputed: fail("disputed") });
    expect(await failure(weatherPass(waiting, season, now, blind))).toEqual(["disputed"]);
  });

  it("fails once a day over a report that a market still misses a day later", async () => {
    const late = (iso: string, d = waiting) => failure(weatherPass(d, season, at(iso), steps()));
    const missing = [expect.stringMatching(/a day later: \S+ 20261226 EVENING, .+ MORNING\./)];
    expect(await late("2026-12-28T04:30:00Z")).toBe("ok");
    expect(await late("2026-12-28T08:20:00Z")).toEqual(missing);
    expect(await late("2026-12-28T10:20:00Z")).toBe("ok");
    expect(await late("2026-12-28T08:20:00Z", deployment([]))).toBe("ok");
  });
});

describe("the weather's own file", () => {
  let dir: string;
  beforeEach(() => (dir = mkdtempSync(join(tmpdir(), "fp-weather-"))));
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  const live = (name = "live.json") =>
    runOn(
      join(dir, name),
      () => {},
      (d) => {
        if (name !== "live.json") d.contracts!.oracle!.id = "COTHER";
      },
    ).file;

  it("starts empty on the live contracts and goes on where it was", () => {
    const path = join(dir, "weather.json");
    const file = weatherFile(path, live());
    expect(file.data).toMatchObject({
      kind: "rehearsal",
      accounts: live().data.accounts,
      contracts: { oracle: live().contract("oracle"), market: { id: "CMARKET" } },
      vintages: [],
      markets: [],
      txs: [],
    });
    file.data.txs.push({ hash: "a" } as never);
    file.save();
    expect(weatherFile(path, live()).data.txs).toHaveLength(1);
    expect(() => weatherFile(path, live("other.json"))).toThrow("other contracts");
  });

  it("keeps the forecast that a day's first market was opened with", async () => {
    const file = weatherFile(join(dir, "weather.json"), live());
    const forecast = vi.fn(async () => 46n);
    expect(await plannedHigh(file, 20261229, forecast)).toBe(46n);
    forecast.mockResolvedValue(50n);
    const next = DeploymentFile.load(file.path);
    expect(await plannedHigh(next, 20261229, forecast)).toBe(46n);
    expect(await plannedHigh(next, 20261230, forecast)).toBe(50n);
    const saved = JSON.parse(readFileSync(file.path, "utf8")) as Deployment;
    expect(saved.forecasts!.map((f) => [f.period, f.high])).toEqual([
      [20261229, "46"],
      [20261230, "50"],
    ]);
  });
});
