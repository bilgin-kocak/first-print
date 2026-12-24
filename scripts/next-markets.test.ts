import type { Deployment, MarketRecord } from "@first-print/chain";
import { SERIES, blsReleaseTime } from "@first-print/core";
import { repoRoot } from "@first-print/watcher";
import { describe, expect, it } from "vitest";
import { dueReleases, loadSchedule, nextMarkets, type Release } from "./next-markets";

const releases = loadSchedule(repoRoot());
const at = (series: string, label: string) => releases.find((r) => r.series === series && r.label === label)!;
const [JOBS, GDP] = [SERIES.US_PAYEMS_CHG.id, SERIES.US_REAL_GDP_SAAR.id];

describe("the release schedule", () => {
  it("has each figure at 08:30 in Washington, with a label its series knows, in the series' order", () => {
    for (const r of releases) {
      expect(Date.parse(r.released_at) / 1000).toBe(blsReleaseTime(r.released_at.slice(0, 10)));
      expect(SERIES[r.series as keyof typeof SERIES].labels).toContain(r.label);
    }
    expect(at(JOBS, "FIRST").released_at < at(JOBS, "REV1").released_at).toBe(true);
    expect(at(GDP, "ADV").released_at < at(GDP, "SECOND").released_at).toBe(true);
  });
});

describe("the markets on the next figures", () => {
  const specs = nextMarkets(releases);

  it("asks each question twice, once per rule, with everything else but the deadline alike", () => {
    expect(specs).toHaveLength(4);
    for (const [first, revised] of [specs.slice(0, 2), specs.slice(2)]) {
      const { name: n1, policy: p1, resolveBy: d1, ...rest1 } = first!;
      const { name: n2, policy: p2, resolveBy: d2, ...rest2 } = revised!;
      expect(rest2).toEqual(rest1);
      expect(p1.tag).toBe("FirstPrint");
      expect(p2.tag).toBe("Label");
      expect(n1).not.toBe(n2);
      expect(d2 > d1).toBe(true);
    }
  });

  it("closes betting before the first figure is out, and waits a week for each figure", () => {
    const [j1, j2, g1, g2] = specs.map((s) => ({ closes: Number(s.bettingClosesAt), by: Number(s.resolveBy) }));
    const iso = (s: number) => new Date(s * 1000).toISOString();
    expect(iso(j1!.closes)).toBe("2027-01-08T13:29:00.000Z");
    expect(iso(j2!.closes)).toBe("2027-01-08T13:29:00.000Z");
    expect(iso(g1!.closes)).toBe("2027-01-28T13:29:00.000Z");
    expect(iso(g2!.closes)).toBe("2027-01-28T13:29:00.000Z");
    expect([j1!.by, j2!.by, g1!.by, g2!.by].map(iso)).toEqual([
      "2027-01-15T13:30:00.000Z",
      "2027-02-12T13:30:00.000Z",
      "2027-02-04T13:30:00.000Z",
      "2027-03-04T13:30:00.000Z",
    ]);
  });

  it("stakes the same on both sides, so the odds start even", () => {
    for (const s of specs) expect(s.bets.map((b) => [b.side, b.amount])).toEqual([["Yes", 500_000_000n], ["No", 500_000_000n]]);
  });

  it("fits what the market contract accepts", () => {
    for (const s of specs) {
      expect(s.question.length).toBeLessThanOrEqual(200);
      expect(s.scale).toBe(SERIES[s.series as keyof typeof SERIES].scale);
    }
  });
});

describe("what is due", () => {
  const market = (series: string, period: number, over: Partial<MarketRecord> = {}) =>
    ({ series, period, bets: [], claims: [], ...over }) as unknown as MarketRecord;
  const deployment = (markets: MarketRecord[], vintages: Array<Pick<Release, "series" | "period" | "label">> = []) =>
    ({ markets, vintages }) as unknown as Deployment;
  const out = Date.parse(at(JOBS, "FIRST").released_at);
  const waiting = deployment([market(JOBS, 202612), market(GDP, 20264)]);

  it("is nothing before a figure is out, and the figure from then on", () => {
    expect(dueReleases(waiting, releases, out - 1)).toEqual([]);
    expect(dueReleases(waiting, releases, out)).toEqual([at(JOBS, "FIRST")]);
  });

  it("keeps the oracle's order when several are out", () => {
    const later = Date.parse("2027-03-01T00:00:00Z");
    expect(dueReleases(waiting, releases, later).map((r) => r.label)).toEqual(["FIRST", "ADV", "REV1", "SECOND"]);
  });

  it("skips a figure the oracle already holds", () => {
    const recorded = deployment(waiting.markets, [{ series: JOBS, period: 202612, label: "FIRST" }]);
    expect(dueReleases(recorded, releases, out)).toEqual([]);
  });

  it("skips a figure no open market waits for", () => {
    const settled = market(JOBS, 202612, { settle: { state: '{"tag":"Void"}', answer: "" } });
    expect(dueReleases(deployment([settled]), releases, out)).toEqual([]);
    expect(dueReleases(deployment([market(JOBS, 202611)]), releases, out)).toEqual([]);
  });
});
