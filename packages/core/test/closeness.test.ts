import { describe, expect, it } from "vitest";
import {
  GROWTH_MEASURE,
  JOBS_MEASURE,
  bucketOf,
  buckets,
  coverPrice,
  distance,
  type PaidReport,
} from "../src/closeness";

const report = (figure: string, questions: string[], changed: string[] = []): PaidReport => ({
  paid: { figure },
  later: ["1.6"],
  questions: questions.map((q) => [q] as const),
  changed,
});

describe("closeness", () => {
  it("measures without the noise of decimals", () => {
    expect(distance(report("0.3", []), "0.1", GROWTH_MEASURE)).toBe(2);
    expect(distance(report("-0.6", []), "0.5", GROWTH_MEASURE)).toBe(11);
    expect(distance(report("1.4", []), "1.25", GROWTH_MEASURE)).toBe(1.5);
    expect(distance(report("147000", []), "100000", JOBS_MEASURE)).toBe(47);
  });

  it("puts every question into one bucket, those on an edge into the closer one", () => {
    const all = buckets(
      [report("2.0", ["1.8", "1.75", "5.0"], ["1.75"]), { ...report("9", ["9"]), later: [] }],
      {
        unit: 10,
        edges: [
          [2, "close"],
          [Infinity, "far"],
        ],
      },
    );
    expect(all).toEqual([
      { upTo: 2, words: "close", asked: 1, changed: 0 },
      { upTo: Infinity, words: "far", asked: 2, changed: 1 },
    ]);
    expect(bucketOf(all, 2)).toBe(all[0]);
    expect(bucketOf(all, 2.5)).toBe(all[1]);
  });

  it("never prices cover at nothing", () => {
    const priced = (changed: number, asked: number) =>
      coverPrice({ upTo: 1, words: "", asked, changed });
    expect([priced(27, 54), priced(18, 54), priced(2, 206), priced(0, 121)]).toEqual([
      50, 33, 1, 1,
    ]);
  });
});
