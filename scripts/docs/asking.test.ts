import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { askBlock, askFeedBlock, seriesBlock } from "./asking";
import { readInputs } from "./inputs";

const files = readInputs(resolve(__dirname, "../.."));
/**
 * With the figures that were out by December 1, 2026: the hourly job adds the next ones to the file
 * (due.ts). The weather has a test of its own (weather.test.ts).
 */
const live = {
  ...files.live!,
  vintages: files.live!.vintages.filter((v) => v.released_at < Date.UTC(2026, 11, 1) / 1000),
};
const inputs = { ...files, live, days: undefined };
const rowsOf = (block: string) =>
  block
    .split("\n")
    .filter((l) => l.startsWith("| "))
    .slice(1);

describe("what the live oracle can be asked", () => {
  it("tells a developer what the live oracle can be asked: series, periods, estimates, units and what stands behind them", () => {
    const block = seriesBlock(inputs);
    const rows = rowsOf(block);
    expect(rows.map((r) => r.split("`")[1])).toEqual([
      "US_REAL_GDP_SAAR",
      "US_PCE_PRICES_SAAR",
      "US_PAYEMS_CHG",
      "NHC_LANDFALL_MB",
    ]);
    expect(rows[0]).toMatch(
      / `34` is 3\.4% \| `20263` is Q3 2026 \| `ADV`, `SECOND`, `THIRD` \| Q4 2025 to Q3 2026 \| BEA's report, whose hash Commerce posted \|$/,
    );
    expect(rows.find((r) => r.includes("US_PAYEMS_CHG"))).toMatch(
      /`147` is 147K \| `202506` is Jun 2025 \| `FIRST`, `REV1`, `REV2`, `BENCH` \| Jun 2025 \| .*\*\*Attested-only\*\* \|$/,
    );
    expect(rows.find((r) => r.includes("NHC_LANDFALL_MB"))).toMatch(
      /`892` is 892 mb \| `2025113` is AL132025, Hurricane Melissa \| .* \| Hurricane Patricia, Hurricane Melissa \| .*\*\*Attested-only\*\* \|$/,
    );
    for (const s of live.series!) {
      const attested = live.vintages.some((v) => v.series === s.id && v.tier === "AttestedOnly");
      expect(rows.find((r) => r.includes(s.id))!.includes("**Attested-only**")).toBe(attested);
    }
    expect(block).toContain(`**${live.vintages.length} versions**`);

    // When the next jobs figure comes, the months in between are still missing.
    const next = {
      ...live.vintages.find((v) => v.series === "US_PAYEMS_CHG")!,
      period: 202612,
      value: "90",
    };
    const later = seriesBlock({ ...inputs, live: { ...live, vintages: [...live.vintages, next] } });
    expect(rowsOf(later).find((r) => r.includes("US_PAYEMS_CHG"))).toMatch(
      /`90` is 90K \| `202612` is Dec 2026 \| .* \| Jun 2025, Dec 2026 \|/,
    );
    expect(seriesBlock({ ...inputs, live: undefined })).toBe("No live oracle yet.");
  });

  it("asks the live oracle from a terminal, and says how much it holds", () => {
    const ask = askBlock(inputs);
    expect(ask).toContain(`--id ${live.contracts!.oracle!.id} \\\n`);
    expect(ask).toContain(`--series US_REAL_GDP_SAAR --period 20263 --policy '"FirstPrint"'\n`);
    expect(ask).toContain('`{"Ready":["34","ADV",1793277000]}` (3.4%)');
    expect(ask).toContain('`{"Ready":["43","SECOND",1795613400]}` (4.3%)');
    expect(ask).toContain(
      `The live oracle holds **${live.vintages.length} versions** of ${live.series!.length} series.`,
    );
    expect(ask).toContain("daily highs are attested-only");
    expect(ask).toContain(`takes the same call at \`${live.contracts!.witness!.id}\``);
    const { witness: _, ...others } = live.contracts!;
    expect(() => askBlock({ ...inputs, live: { ...live, contracts: others } })).toThrow(/witness/);
    expect(askBlock({ ...inputs, live: undefined })).toBe("No live oracle yet.");
  });

  it("takes the last record of an estimate, and refuses to write without one", () => {
    const again = live.vintages.find((v) => v.label === "SECOND" && v.period === 20263)!;
    const proposedAgain = { ...again, attempt: 1, value: "44" };
    const redone = { ...live, vintages: [...live.vintages, proposedAgain] };
    expect(askBlock({ ...inputs, live: redone })).toContain('["44","SECOND"');
    const without = { ...live, vintages: live.vintages.filter((v) => v !== again) };
    expect(() => askBlock({ ...inputs, live: without })).toThrow(
      "the live oracle doesn't hold SECOND of 20263",
    );
  });

  it("asks the live price feed the way a contract that reads prices does", () => {
    const ask = askFeedBlock(inputs);
    expect(ask).toContain(`--id ${live.contracts!.feed!.id} \\\n`);
    expect(ask).toContain(`-- lastprice --asset '{"Other":"20263_SECOND"}'\n`);
    expect(ask).toContain("`430000000000000`: 4.3%, in 14 decimals");
    expect(askFeedBlock({ ...inputs, live: undefined })).toBe("No live feed yet.");
  });
});
