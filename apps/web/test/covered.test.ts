import { describe, expect, it } from "vitest";
import { changes, coverable } from "../src/covered";
import { DEPLOYMENTS } from "../src/data";
import { GDP_GROWTH, JOBS } from "../src/figures";
import { growth, jobs } from "../src/revised-answers";
import { live } from "./live";

describe("coverable", () => {
  const all = coverable(live);

  it("offers the reports whose later versions are on the oracle, jobs first", () => {
    expect(all[0]).toMatchObject({ figure: JOBS, period: 202506, first: { value: 147 } });
    expect(all[0]!.later.map((v) => v.value)).toEqual([14, -13]);
    const quarters = all.slice(1);
    expect(quarters.every((r) => r.figure === GDP_GROWTH)).toBe(true);
    expect(quarters.map((r) => r.period)).toContain(20263);
    expect(coverable({ ...live, vintages: [] })).toEqual([]);
  });

  it("leaves out a report whose own offer still waits for a figure", () => {
    const november = live.covers!.find((c) => c.period === 202611)!;
    const first = DEPLOYMENTS.find((d) => d.file === live.file)!.vintages.find(
      (v) => v.period === 202611 && v.label === "FIRST",
    )!;
    const vintages = [...live.vintages, first, { ...first, label: "REV1", value: "12" }];
    const periods = (covers: typeof live.covers) =>
      coverable({ ...live, covers, vintages }).map((r) => r.period);
    expect(periods([{ ...november, settle: undefined }])).not.toContain(202611);
    expect(periods([{ ...november, settle: { outcome: "Changed" } }])[0]).toBe(202611);
  });

  it("counts every question of Kalshi's that a later estimate followed", () => {
    for (const [r, answers] of [
      [all[0]!, jobs],
      [all[1]!, growth],
    ] as const) {
      const sum = (of: "asked" | "changed") => r.history.reduce((n, b) => n + b[of], 0);
      expect(sum("asked")).toBe(answers.followed.questions);
      expect(sum("changed")).toBe(answers.changed.questions);
    }
  });

  it("agrees with Kalshi's record on which answers changed", () => {
    for (const r of all) {
      const known = (r.figure === JOBS ? jobs : growth).reports.find(
        (x) => Number(x.period.replace(/-Q?/, "")) === r.period,
      )!;
      for (const q of r.questions) {
        const line = String(r.figure === JOBS ? q.above * 1000 : q.above / 10);
        const kept = known.questions.find(([above]) => Number(above) === Number(line))!;
        expect(kept[1]).toBe(q.paid.toLowerCase());
        const changed = known.changed.some((above) => Number(above) === Number(line));
        expect(changes(r, q) !== undefined, `${r.period} above ${line}`).toBe(changed);
      }
    }
  });

  it("opens with the closest question that a later figure changed", () => {
    expect(all[0]!.opens).toMatchObject({ above: 100, paid: "YES", far: "47,000 jobs" });
    expect(all[0]!.opens.bucket).toMatchObject({ asked: 54, changed: 18 });
    const q3 = all.find((r) => r.period === 20263)!;
    expect(q3.opens).toMatchObject({ above: 35, paid: "NO", far: "0.1 points" });
  });

  it("leaves out a line that the oracle can't hold", () => {
    const q4 = growth.reports.find((r) => r.period === "2025-Q4")!;
    expect(q4.questions.map(([above]) => above)).toContain("1.25");
    const offered = all.find((r) => r.period === 20254)?.questions.map((q) => q.above);
    expect(offered).not.toContain(13);
    expect(offered).toHaveLength(7);
  });
});
