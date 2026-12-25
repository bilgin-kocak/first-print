import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { Deployment } from "@first-print/chain";
import { MAX_TIMELINE, fold, renderLiveCapture, runs } from "./live-capture";

const demo = JSON.parse(
  readFileSync(resolve(__dirname, "../deployments/testnet.json"), "utf8"),
) as Deployment;

const watchLog = [
  "[2026-12-23T13:25:01.120Z] watch: since 2026-12-23T00:00:00Z, polling from 2026-12-23T13:25:00Z to 2026-12-24T20:30:00Z",
  "    https://www.bea.gov/x.pdf: 404",
  "[2026-12-23T16:40:12.000Z] MATCH: posting | memo",
].join("\n");

describe("live capture", () => {
  it("says plainly that nothing was captured without a live deployment", () => {
    const md = renderLiveCapture(undefined, []);
    expect(md).toContain("doesn't exist yet");
    expect(md).toContain("No bootstrap, watch or settle run has committed a log yet.");
  });

  it("leaves probes out and keeps runs in order, timestamped lines only", () => {
    const rs = runs([
      { name: "20261223T132500Z-watch-9-shift-1.log", text: watchLog },
      { name: "20261220T202339Z-probe-1.log", text: "[2026-12-20T20:23:39Z] probe" },
      { name: "20261222T100000Z-bootstrap-5.log", text: "[2026-12-22T10:00:00Z] deploy" },
    ]);
    expect(rs.map((r) => r.action)).toEqual(["bootstrap", "watch"]);
    expect(rs[1]).toMatchObject({
      shift: "1",
      first: "2026-12-23T13:25:01",
      last: "2026-12-23T16:40:12",
    });
    expect(rs[1]!.lines).toHaveLength(2);
  });

  it("escapes table cells and caps the timeline with a count", () => {
    const many = Array.from(
      { length: MAX_TIMELINE + 5 },
      (_, i) => `[2026-12-23T13:${String(i % 60).padStart(2, "0")}:00Z] line ${i}`,
    ).join("\n");
    const md = renderLiveCapture(undefined, [
      { name: "20261223T132500Z-watch-9-shift-1.log", text: watchLog },
      { name: "20261223T192500Z-watch-9-shift-2.log", text: many },
    ]);
    expect(md).toContain("MATCH: posting \\| memo |");
    expect(md).toContain("2026-12-23T16:40:12  MATCH: posting | memo");
    expect(md).toContain("7 later lines are in the log files above.");
  });

  it("folds repeated messages and leaves everything else as it was", () => {
    const beat = "watching: 0 posting(s) handled";
    expect(
      fold([
        ["2026-12-23T14:00:00", beat],
        ["2026-12-23T14:10:00", beat],
        ["2026-12-23T14:20:00", beat],
        ["2026-12-23T14:21:00", "MATCH: posting"],
        ["2026-12-23T14:30:00", beat],
      ]),
    ).toEqual([
      ["2026-12-23T14:00:00", `${beat} (and 2 more until 2026-12-23T14:20:00)`],
      ["2026-12-23T14:21:00", "MATCH: posting"],
      ["2026-12-23T14:30:00", beat],
    ]);
  });

  it("reports a THIRD record and its market from the deployment file", () => {
    const sample = demo.vintages.find((v) => v.label === "SECOND" && v.period === 20263)!;
    const market = demo.markets[1]!;
    const live: Deployment = {
      ...demo,
      kind: "live",
      vintages: [{ ...sample, label: "THIRD" }],
      markets: [{ ...market, policy: "Label(THIRD)" }],
    };
    const md = renderLiveCapture(live, []);
    expect(md).toContain("**Q3 2026 THIRD, GDP growth = 4.3%**");
    expect(md).toContain(sample.commerce_tx!.slice(0, 10));
    expect(md).toContain("Outcome: YES");
    expect(md).toContain("bettor-yes claimed 100 XLM");
  });

  it("says when the deployment has no THIRD record", () => {
    expect(renderLiveCapture({ ...demo, kind: "live", vintages: [], markets: [] }, [])).toContain(
      "No Q3 2026 THIRD record",
    );
  });
});
