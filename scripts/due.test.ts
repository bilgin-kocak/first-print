import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Deployment, MarketRecord } from "@first-print/chain";
import { SERIES, sha256Hex, type OfficialPosting } from "@first-print/core";
import { repoRoot, type DownloadedPdf } from "@first-print/watcher";
import { describe, expect, it, vi } from "vitest";
import { duePass, dueReleases, matchRelease } from "./due";
import { loadSchedule, type Release } from "./next-markets";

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
type Held = Pick<Release, "series" | "period" | "label">;
const deployment = (
  markets: MarketRecord[],
  vintages: Held[] = [],
  series: string[] = [JOBS, GDP],
) => ({ markets, vintages, series: series.map((id) => ({ id })) }) as unknown as Deployment;
const waiting = deployment([market(JOBS, 202612), market(GDP, 20264)]);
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

  it("skips a figure no open market waits for", () => {
    expect(dueReleases(deployment([market(JOBS, 202612, REFUNDED)]), releases, OUT)).toEqual([]);
    expect(dueReleases(deployment([market(JOBS, 202611)]), releases, OUT)).toEqual([]);
  });
});

describe("one pass", () => {
  const steps = (record: (r: Release) => Promise<void> = async () => {}) => ({
    record: vi.fn(record),
    settle: vi.fn(async (_: readonly MarketRecord[]) => {}),
    log: vi.fn((_: string) => {}),
  });
  const HOUR = 3_600_000;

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

  it("goes on when a figure isn't there yet", async () => {
    const s = steps(async (r) => {
      if (r.series === JOBS) throw new Error("period 202612 is not in this vintage");
    });
    await duePass(waiting, releases, Date.parse(at(GDP, "ADV").released_at), s);
    expect(s.record.mock.calls.map(([r]) => r.series)).toEqual([JOBS, GDP]);
    expect(s.log).toHaveBeenCalledWith("not recorded: period 202612 is not in this vintage");
    expect(s.settle).toHaveBeenCalledTimes(1);
  });

  it("fails in two hours of each day, after settling, over a figure that is two days late", async () => {
    const pass = (now: number, d = waiting) => {
      const s = steps(async () => {
        throw new Error("refused");
      });
      return duePass(d, releases, now, s).then(
        () => "ok",
        (e: Error) => `${s.settle.mock.calls.length} ${e.message}`,
      );
    };
    const afterTwoDays = OUT + 49 * HOUR; // 14:30 UTC
    expect(await pass(OUT + 25 * HOUR)).toBe("ok");
    expect(await pass(afterTwoDays - HOUR)).toBe("ok");
    expect(await pass(afterTwoDays)).toBe(
      "1 still missing two days after its release: US_PAYEMS_CHG 202612 FIRST",
    );
    expect(await pass(afterTwoDays + HOUR)).toContain("still missing");
    expect(await pass(afterTwoDays + 2 * HOUR)).toBe("ok");
    expect(await pass(afterTwoDays + 24 * HOUR)).toContain("still missing");
    expect(await pass(afterTwoDays, deployment([market(JOBS, 202612, REFUNDED)]))).toBe("ok");
  });
});

describe("the posting behind a GDP release", () => {
  const file = (name: string): DownloadedPdf => {
    const bytes = new Uint8Array(readFileSync(join(root, "fixtures/bea", name)));
    return { url: `https://bea.test/${name}`, bytes, sha256: sha256Hex(bytes) } as DownloadedPdf;
  };
  const [second, third, letter] = [
    file("gdp3q26-2nd.pdf"),
    file("gdp2q26-3rd.pdf"),
    new TextEncoder().encode("not a PDF"),
  ];
  const post = (memo_hex: string) =>
    ({ tx_hash: `tx-${memo_hex.slice(0, 4)}`, memo_hex }) as OfficialPosting;
  const awaited: Release = {
    series: GDP,
    period: 20263,
    label: "SECOND",
    released_at: "2026-11-25T13:30:00Z",
  };
  const served = [
    second,
    third,
    {
      url: "https://bea.test/letter.pdf",
      bytes: letter,
      sha256: sha256Hex(letter),
    } as DownloadedPdf,
  ];
  const match = async (p: OfficialPosting) => {
    const pdf = served.find((f) => f.sha256 === p.memo_hex);
    return pdf
      ? { matched: true as const, pdf }
      : { matched: false as const, tried: [{ url: second.url, error: "HTTP 404" }] };
  };

  it("is found behind hashes of something else", async () => {
    const lines: string[] = [];
    const postings = [
      post("ab".repeat(32)),
      post(sha256Hex(letter)),
      post(third.sha256),
      post(second.sha256),
    ];
    const found = await matchRelease(awaited, postings, match, (l) => lines.push(l));
    expect(found).toEqual({ posting: postings[3], pdf: second });
    expect(lines).toHaveLength(3);
    expect(lines[0]).toContain(
      "no file of BEA's has this hash\n    https://bea.test/gdp3q26-2nd.pdf: HTTP 404",
    );
    expect(lines[2]).toBe(`posting ${postings[2]!.tx_hash} is of ${third.url}: 20262 THIRD`);
  });

  it("is refused when there is none", async () => {
    const none = (postings: OfficialPosting[]) => matchRelease(awaited, postings, match, () => {});
    await expect(none([])).rejects.toThrow("Commerce has posted no hash since the release");
    await expect(none([post(third.sha256)])).rejects.toThrow(
      "no hash posted since the release leads to this figure",
    );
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
