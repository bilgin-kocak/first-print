import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DeploymentFile } from "@first-print/chain";
import type { FakeChain } from "@first-print/chain/testing";
import { SERIES } from "@first-print/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  disputedFigures,
  proposePayems,
  repoRoot,
  ruleOnChallenge,
  skipVersion,
} from "../src/index";
import { runOn } from "./fake-run";

const held = vi.hoisted(() => ({ chain: undefined as unknown as FakeChain }));
vi.mock("@first-print/chain", async (original) => {
  const actual = await original<typeof import("@first-print/chain")>();
  const { FakeChain } = await import("@first-print/chain/testing");
  held.chain = new FakeChain();
  return { ...actual, ...held.chain.functions(actual.ContractCallError) };
});

let dir: string;
let lines: string[];
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "fp-admin-"));
  lines = [];
  held.chain.reset();
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const run = (name = "live.json") => runOn(join(dir, name), (l) => lines.push(l));
const saved = (name = "live.json") => DeploymentFile.load(join(dir, name)).data;

describe("skipping a version that will never come", () => {
  const ADV = { series: SERIES.US_REAL_GDP_SAAR.id, period: 20264, label: "ADV" };

  it("tells the oracle once, and writes that down", async () => {
    for (let i = 0; i < 2; i++) await skipVersion(run(), ADV);
    expect(held.chain.sent).toEqual(["skip US_REAL_GDP_SAAR 20264 ADV"]);
    expect(saved().skipped).toEqual([{ ...ADV, tx: "tx0" }]);
    expect(saved().txs.map((t) => t.hash)).toEqual(["tx0"]);
    expect(lines).toEqual(Array(2).fill("US_REAL_GDP_SAAR 20264 ADV: skipped in tx0"));
  });

  it("finds the transaction in the next run when its answer got lost", async () => {
    held.chain.losesAnswerTo = 0;
    await expect(skipVersion(run(), ADV)).rejects.toThrow("socket hang up");
    expect(saved().skipped).toBeUndefined();
    await skipVersion(run(), ADV);
    expect(held.chain.sent).toHaveLength(1);
    expect(saved().skipped).toEqual([{ ...ADV, tx: "tx0" }]);
    expect(saved().txs.map((t) => t.hash)).toEqual(["tx0"]);
  });

  it("writes it down without a transaction that the network has forgotten", async () => {
    await skipVersion(run("lost.json"), ADV);
    held.chain.forgetful = true;
    await skipVersion(run(), ADV);
    expect(saved().skipped).toEqual([ADV]);
    expect(saved().txs).toEqual([]);
    expect(lines.at(-1)).toContain("a transaction that the network has forgotten");
  });
});

describe("ruling on a challenge", () => {
  const { entries } = JSON.parse(
    readFileSync(join(repoRoot(), "fixtures/labor/index.json"), "utf8"),
  ) as { entries: Array<{ file: string; released_at_unix: number; url: string }> };
  const JUNE = { series: SERIES.US_PAYEMS_CHG.id, period: 202506 };
  const FIRST = { ...JUNE, label: "FIRST" };
  /** Puts the first two versions of June's jobs figure on the oracle. */
  const propose = async (name?: string) => {
    for (const [i, label] of ["FIRST", "REV1"].entries())
      await proposePayems(run(name), {
        label,
        period: JUNE.period,
        csv: readFileSync(join(repoRoot(), "fixtures/labor", entries[i]!.file), "utf8"),
        releasedAt: entries[i]!.released_at_unix,
        sourceUrl: entries[i]!.url,
      });
  };
  const status = () =>
    held.chain.periods.get("US_PAYEMS_CHG 202506")!.vintages.map((v) => v.status.tag);

  it("names the challenged figures until there is a ruling", async () => {
    await propose();
    const waiting = () => disputedFigures(run(), [{ series: JUNE.series, period: 202612 }, JUNE]);
    expect(await waiting()).toEqual([]);
    held.chain.challenge(FIRST);
    expect(await waiting()).toEqual([FIRST]);
    await ruleOnChallenge(run(), FIRST, true);
    expect(await waiting()).toEqual([]);
  });

  it.each([
    { keep: true, now: "Final", words: "kept", voided: undefined },
    { keep: false, now: "Voided", words: "thrown out", voided: "tx2" },
  ])(
    "makes the figure $now, once, also after a lost answer",
    async ({ keep, now, words, voided }) => {
      await propose();
      held.chain.challenge(FIRST);
      held.chain.losesAnswerTo = 2;
      await expect(ruleOnChallenge(run(), FIRST, keep)).rejects.toThrow("socket hang up");
      expect(saved().vintages.map((v) => v.voided_tx)).toEqual([undefined, undefined]);

      for (let i = 0; i < 2; i++) await ruleOnChallenge(run(), FIRST, keep);
      expect(held.chain.sent.slice(2)).toEqual(["resolve dispute US_PAYEMS_CHG 202506 FIRST"]);
      expect(status()).toEqual([now, "Proposed"]);
      expect(saved().vintages.map((v) => v.voided_tx)).toEqual([voided, undefined]);
      expect(saved().txs.map((t) => t.hash)).toEqual(["tx0", "tx1", "tx2"]);
      expect(lines.at(-1)).toBe(`US_PAYEMS_CHG 202506 FIRST: ${words} in tx2`);
    },
  );

  it("refuses to rule where nobody has challenged, or against its own ruling", async () => {
    await propose();
    await expect(ruleOnChallenge(run(), FIRST, false)).rejects.toThrow("nobody has challenged it");
    await expect(ruleOnChallenge(run(), { ...JUNE, label: "BENCH" }, false)).rejects.toThrow(
      "nobody has challenged it",
    );
    held.chain.challenge(FIRST);
    await ruleOnChallenge(run(), FIRST, true);
    await expect(ruleOnChallenge(run(), FIRST, false)).rejects.toThrow(
      "the ruling was the other one, it is Final",
    );
    expect(held.chain.sent).toHaveLength(3);
  });

  it("rules only where it can record the ruling", async () => {
    await propose();
    held.chain.challenge(FIRST);
    const other = run();
    other.file.data.vintages = [];
    await expect(ruleOnChallenge(other, FIRST, false)).rejects.toThrow(
      `US_PAYEMS_CHG 202506 FIRST isn't in ${other.file.path}`,
    );
    expect(held.chain.sent).toHaveLength(2);
  });

  it("refuses to invent the ruling that threw a figure out once the network has forgotten it", async () => {
    await propose();
    held.chain.challenge(FIRST);
    held.chain.losesAnswerTo = 2;
    await expect(ruleOnChallenge(run(), FIRST, false)).rejects.toThrow("socket hang up");
    held.chain.forgetful = true;
    await expect(ruleOnChallenge(run(), FIRST, false)).rejects.toThrow(
      "was thrown out, but the network has forgotten the transaction",
    );
    expect(saved().vintages[0]!.voided_tx).toBeUndefined();
  });
});
