import { readFileSync } from "node:fs";
import { join } from "node:path";
import { JOBS_MEASURE, bucketOf, buckets, coverPrice, distance } from "@first-print/core";
import { repoRoot } from "@first-print/watcher";
import { describe, expect, it } from "vitest";
import { loadSchedule } from "./next-markets";
import { NOVEMBER_JOBS, novemberJobsCover } from "./november-jobs-cover";

const root = repoRoot();
const releases = loadSchedule(root);
interface Answers {
  jobs: {
    reports: Array<Parameters<typeof distance>[0] & { period: string; paid: { on: string } }>;
  };
}
const { jobs } = JSON.parse(
  readFileSync(join(root, "fixtures/markets/revised-answers.json"), "utf8"),
) as Answers;
const spec = novemberJobsCover("writer", releases);

describe("the cover on November 2026's jobs", () => {
  const report = jobs.reports.find((r) => r.period === "2026-11")!;

  it("is on a question that Kalshi paid when the first figure came out", () => {
    expect(report.questions.some(([above]) => Number(above) === Number(spec.threshold))).toBe(true);
    expect(NOVEMBER_JOBS.released_at.slice(0, 10)).toBe(report.paid.on);
  });

  it("costs how often a later figure changed an answer that close", () => {
    const history = buckets(jobs.reports, JOBS_MEASURE);
    const n = distance(report, spec.threshold.toString(), JOBS_MEASURE);
    expect(spec.priceBps).toBe(BigInt(coverPrice(bucketOf(history, n)) * 100));
  });

  it("is sold until a minute before the first revision, and waits a week for the second", () => {
    const iso = (s: bigint) => new Date(Number(s) * 1000).toISOString();
    expect(iso(spec.salesCloseAt)).toBe("2027-01-08T13:29:00.000Z");
    expect(iso(spec.fallbackAt)).toBe("2027-02-12T13:30:00.000Z");
  });

  it("can't be offered when the schedule doesn't have the revisions", () => {
    expect(() => novemberJobsCover("writer", [])).toThrow(
      "the schedule has no US_PAYEMS_CHG 202611 REV1",
    );
  });
});
