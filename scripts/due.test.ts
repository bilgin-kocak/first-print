import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { CoverRecord, Deployment, MarketRecord, VersionKey } from "@first-print/chain";
import { SERIES } from "@first-print/core";
import { HttpError, RefusedError, repoRoot } from "@first-print/watcher";
import { describe, expect, it, vi } from "vitest";
import { duePass, dueReleases, type DueSteps } from "./due";
import { loadSchedule } from "./next-markets";

const root = repoRoot();
const releases = loadSchedule(root);
const at = (series: string, label: string) =>
  releases.find((r) => r.series === series && r.label === label)!;
const [JOBS, GDP, PCE] = [
  SERIES.US_PAYEMS_CHG.id,
  SERIES.US_REAL_GDP_SAAR.id,
  SERIES.US_PCE_PRICES_SAAR.id,
];

const market = (series: string, period: number, over: Partial<MarketRecord> = {}) =>
  ({
    id: 13,
    series,
    period,
    betting_closes_at: 0,
    bets: [],
    claims: [],
    ...over,
  }) as unknown as MarketRecord;
const REFUNDED = { settle: { state: '{"tag":"Void"}', answer: "" } };
const deployment = (
  markets: MarketRecord[],
  vintages: VersionKey[] = [],
  series: string[] = [JOBS, GDP],
) => ({ markets, vintages, series: series.map((id) => ({ id })) }) as unknown as Deployment;
const waiting = deployment([market(JOBS, 202612), market(GDP, 20264)]);
const cover = (over: Partial<CoverRecord> = {}) =>
  ({
    name: "november-2026-jobs",
    series: JOBS,
    period: 202611,
    later: ["Label(REV1)", "Label(REV2)"],
    writer: "bettor-no",
    sales_close_at: 0,
    bought: [],
    paid: [],
    ...over,
  }) as unknown as CoverRecord;
const covering = (...covers: CoverRecord[]) => ({ ...deployment([]), covers });
const OUT = Date.parse(at(JOBS, "FIRST").released_at);

describe("what is due", () => {
  it("is nothing before a figure is out, and the figure from then on", () => {
    expect(dueReleases(waiting, releases, OUT - 1)).toEqual([]);
    expect(dueReleases(waiting, releases, OUT)).toEqual([at(JOBS, "FIRST")]);
  });

  it("keeps the oracle's order when several are out", () => {
    const later = Date.parse("2027-03-01T00:00:00Z");
    expect(dueReleases(waiting, releases, later).map((r) => r.label)).toEqual([
      "FIRST",
      "ADV",
      "REV1",
      "SECOND",
    ]);
  });

  it("skips a figure the oracle already holds", () => {
    const recorded = deployment(waiting.markets, [
      { series: JOBS, period: 202612, label: "FIRST" },
    ]);
    expect(dueReleases(recorded, releases, OUT)).toEqual([]);
  });

  it("goes on with a GDP release until the PCE price index in it is recorded too", () => {
    const growth = { series: GDP, period: 20264, label: "ADV" };
    const now = Date.parse(at(GDP, "ADV").released_at);
    const open = [market(GDP, 20264)];
    expect(dueReleases(deployment(open, [growth], [GDP, PCE]), releases, now)).toEqual([
      at(GDP, "ADV"),
    ]);
    expect(
      dueReleases(
        deployment(open, [growth, { ...growth, series: PCE }], [GDP, PCE]),
        releases,
        now,
      ),
    ).toEqual([]);
  });

  it("has the revisions that an offer of cover waits for, until it is settled", () => {
    const due = (c: CoverRecord, now: number) =>
      dueReleases(covering(c), releases, now).map((r) => `${r.period} ${r.label}`);
    const second = Date.parse("2027-02-05T13:30:00Z");
    expect(due(cover(), OUT - 1)).toEqual([]);
    expect(due(cover(), OUT)).toEqual(["202611 REV1"]);
    expect(due(cover(), second)).toEqual(["202611 REV1", "202611 REV2"]);
    expect(due(cover({ later: ["Label(REV1)"] }), second)).toEqual(["202611 REV1"]);
    expect(due(cover({ settle: { outcome: "Changed" } }), second)).toEqual([]);
  });

  it("skips a figure no open market waits for", () => {
    expect(dueReleases(deployment([market(JOBS, 202612, REFUNDED)]), releases, OUT)).toEqual([]);
    expect(dueReleases(deployment([market(JOBS, 202610)]), releases, OUT)).toEqual([]);
  });
});

describe("one pass", () => {
  /** Every step works and finds nothing wrong, except for what a test makes of it. */
  const steps = (over: Partial<DueSteps> = {}) => ({
    record: vi.fn(over.record ?? (async () => {})),
    settle: vi.fn(over.settle ?? (async () => {})),
    settleCovers: vi.fn(over.settleCovers ?? (async () => {})),
    disputed: vi.fn(over.disputed ?? (async () => [])),
    log: vi.fn((_: string) => {}),
  });
  const HOUR = 3_600_000;
  const failure = (pass: Promise<void>) =>
    pass.then(
      () => "ok",
      (e: AggregateError) => e.errors.map((x: Error) => x.message),
    );

  it("records what is due and then settles every open market whose betting has closed", async () => {
    const closes = (id: number, ms: number) =>
      market(JOBS, 202612, { id, betting_closes_at: ms / 1000 });
    const d = deployment([
      closes(0, OUT - HOUR),
      closes(1, OUT + HOUR),
      { ...closes(2, OUT - HOUR), ...REFUNDED },
    ]);
    const s = steps();
    await duePass(d, releases, OUT, s);
    expect(s.record.mock.calls).toEqual([[at(JOBS, "FIRST")]]);
    expect(s.settle.mock.calls[0]![0].map((m) => m.id)).toEqual([0]);
    expect(s.record.mock.invocationCallOrder[0]!).toBeLessThan(
      s.settle.mock.invocationCallOrder[0]!,
    );
  });

  it("settles the cover that nobody can buy any more, until everyone is paid", async () => {
    const done = { outcome: "Stood" } as const;
    const paid = [{ role: "bettor-no", amount: "1" }];
    const d = covering(
      cover({ name: "open", sales_close_at: OUT / 1000 + 1 }),
      cover({ name: "due", sales_close_at: OUT / 1000 }),
      cover({ name: "unpaid", settle: done }),
      cover({ name: "closed", settle: done, paid }),
    );
    const s = steps({
      settleCovers: async () => {
        throw new Error("cover due: no answer");
      },
    });
    expect(await failure(duePass(d, releases, OUT, s))).toEqual(["cover due: no answer"]);
    const names = (covers: readonly unknown[]) => covers.map((c) => (c as CoverRecord).name);
    expect(names(s.settleCovers.mock.calls[0]![0])).toEqual(["due", "unpaid"]);
    expect(names(s.disputed.mock.calls[0]![0])).toEqual(["due", "unpaid"]);
  });

  it("goes on when a figure isn't there yet or a server is down", async () => {
    const answers: Record<string, Error> = {
      [JOBS]: new RefusedError("202612 is not in this vintage"),
      [GDP]: new HttpError("https://horizon.test/", 503, "busy"),
    };
    const s = steps({
      record: async (r) => {
        throw answers[r.series]!;
      },
    });
    await duePass(waiting, releases, Date.parse(at(GDP, "ADV").released_at), s);
    expect(s.record.mock.calls.map(([r]) => r.series)).toEqual([JOBS, GDP]);
    expect(s.log.mock.calls.map(([line]) => line)).toEqual([
      "due since 2027-01-08T13:30:00Z: US_PAYEMS_CHG 202612 FIRST",
      "not recorded: refused: 202612 is not in this vintage",
      "due since 2027-01-28T13:30:00Z: US_REAL_GDP_SAAR 20264 ADV",
      "not recorded: HTTP 503 for https://horizon.test/: busy",
    ]);
    expect(s.settle).toHaveBeenCalledTimes(1);
  });

  it("does everything that it can before it fails over what it didn't expect", async () => {
    const s = steps({
      record: async (r) => {
        if (r.series === JOBS) throw new TypeError("csv is undefined");
        const cause = new RefusedError("two headlines");
        throw new Error("growth is recorded, PCE prices aren't: refused: two headlines", { cause });
      },
      settle: async () => {
        throw new Error("market #13: no answer");
      },
      disputed: async () => {
        throw new Error("period: no answer");
      },
    });
    const now = Date.parse(at(GDP, "ADV").released_at);
    expect(await failure(duePass(waiting, releases, now, s))).toEqual([
      "csv is undefined",
      "market #13: no answer",
      "period: no answer",
    ]);
    expect(s.record).toHaveBeenCalledTimes(2);
    expect(s.disputed).toHaveBeenCalledTimes(1);
  });

  it("fails over a challenged figure, as long as an open market waits for it", async () => {
    const challenged = { series: JOBS, period: 202612, label: "FIRST" };
    const d = deployment([market(JOBS, 202612)], [challenged]);
    const s = steps({ disputed: async (markets) => (markets.length ? [challenged] : []) });
    expect(await failure(duePass(d, releases, OUT, s))).toEqual([
      'challenged: US_PAYEMS_CHG 202612 FIRST. Rule on it with the live action "rule".',
    ]);
    // Its deadline has passed, so this pass refunds it.
    s.settle.mockImplementation(async ([m]) => void Object.assign(m!, REFUNDED));
    expect(await failure(duePass(d, releases, OUT, s))).toBe("ok");
  });

  it("fails in two hours of each day, after settling, over a figure that is two days late", async () => {
    const refused = async () => {
      throw new RefusedError("not there");
    };
    const pass = async (now: number, d = waiting) => {
      const s = steps({ record: refused });
      const answer = await failure(duePass(d, releases, now, s));
      expect(s.settle).toHaveBeenCalledTimes(1);
      return answer;
    };
    const late = [
      'still missing two days after the release: US_PAYEMS_CHG 202612 FIRST. If it was postponed, correct fixtures/schedule/next.json. If it will never come, use the live action "skip".',
    ];
    const afterTwoDays = OUT + 49 * HOUR; // 14:30 UTC
    expect(await pass(OUT + 25 * HOUR)).toBe("ok");
    expect(await pass(afterTwoDays - HOUR)).toBe("ok");
    expect(await pass(afterTwoDays)).toEqual(late);
    expect(await pass(afterTwoDays + HOUR)).toEqual(late);
    expect(await pass(afterTwoDays + 2 * HOUR)).toBe("ok");
    expect(await pass(afterTwoDays + 24 * HOUR)).toEqual(late);
    expect(await pass(afterTwoDays, deployment([market(JOBS, 202612, REFUNDED)]))).toBe("ok");
  });

  it("names each figure of a release that is late", async () => {
    const growth = { series: GDP, period: 20264, label: "ADV" };
    const now = Date.parse(at(GDP, "ADV").released_at) + 49 * HOUR;
    const names = async (held: VersionKey[]) =>
      (
        await failure(
          duePass(deployment([market(GDP, 20264)], held, [GDP, PCE]), releases, now, steps()),
        )
      )[0];
    expect(await names([])).toContain(
      ": US_REAL_GDP_SAAR 20264 ADV, US_PCE_PRICES_SAAR 20264 ADV. ",
    );
    expect(await names([growth])).toContain(": US_PCE_PRICES_SAAR 20264 ADV. ");
  });
});

describe("the hourly job", () => {
  const workflow = readFileSync(join(root, ".github/workflows/due.yml"), "utf8");
  const schedules = [...workflow.matchAll(/cron: "\d+ \* (\d+)-(\d+) (\d+) \*"/g)].map(
    (m) => m.slice(1).map(Number) as [number, number, number],
  );
  const runsOn = (day: Date) =>
    schedules.some(
      ([from, to, month]) =>
        month === day.getUTCMonth() + 1 && from <= day.getUTCDate() && day.getUTCDate() <= to,
    );

  it.each(releases)(
    "runs until the deadline of the markets on $series $label, $released_at and the week after",
    ({ released_at }) => {
      const days = Array.from(
        { length: 8 },
        (_, n) => new Date(Date.parse(released_at) + n * 86_400_000),
      );
      expect(days.filter((day) => !runsOn(day))).toEqual([]);
    },
  );

  it("stands in for the live watch on the days its market can settle", () => {
    expect(["2026-12-28", "2026-12-29"].filter((day) => !runsOn(new Date(day)))).toEqual([]);
    expect(runsOn(new Date("2026-12-27"))).toBe(false);
  });
});
