import type { Market } from "@first-print/bindings/market";
import type { PeriodState, Policy, Resolution, Vintage } from "@first-print/bindings/oracle";
import type { MarketRecord } from "@first-print/chain/records";
import { describe, expect, it, vi } from "vitest";
import { answers, describeMarket, enumText, type OracleReads } from "../src/markets";

const NOW = 1_800_000_000n;
const GRACE = 172_800n;
const version = (
  label: string,
  value: bigint,
  released_at: bigint,
  o: { status?: Vintage["status"]["tag"]; finalizes_at?: bigint } = {},
) =>
  ({
    input: { label, value, released_at },
    finalizes_at: o.finalizes_at ?? released_at + 3600n,
    status: { tag: o.status ?? "Final" },
  }) as Vintage;

const ADV = version("ADV", 34n, NOW - 900_000n);
const SECOND = version("SECOND", 43n, NOW - 500_000n);

function oracle(
  resolution: Resolution,
  state: Partial<PeriodState> = {},
  now: () => bigint = () => NOW,
) {
  const resolve = vi.fn(async (_series: string, _period: number, _policy: Policy) => resolution);
  const reads: OracleReads = {
    resolve,
    period: async () => ({ skipped: [], vintages: [ADV, SECOND], ...state }),
    labels: async () => ["ADV", "SECOND", "THIRD"],
    asOfGrace: async () => GRACE,
    now: async () => now(),
  };
  return { reads, resolve };
}

const ready = (v: Vintage): Resolution => ({
  tag: "Ready",
  values: [v.input.value, v.input.label, v.input.released_at],
});
const PENDING: Resolution = { tag: "Pending", values: undefined };
const question = (policy: string) => ({ series: "US_REAL_GDP_SAAR", period: 20263, policy });

describe("the oracle's answer, worked out again from its records", () => {
  it.each<[string, Resolution, string]>([
    ["FirstPrint", ready(ADV), `Ready(34, ADV, ${ADV.input.released_at})`],
    ["Label(SECOND)", ready(SECOND), `Ready(43, SECOND, ${SECOND.input.released_at})`],
    ["Label(THIRD)", PENDING, "Pending"],
    [`AsOf(${NOW - 600_000n})`, ready(ADV), `Ready(34, ADV, ${ADV.input.released_at})`],
    [`AsOf(${NOW - GRACE + 1n})`, PENDING, "Pending"],
  ])("agrees on %s", async (policy, resolution, text) => {
    const { reads, resolve } = oracle(resolution);
    expect(await answers(reads, question(policy))).toEqual({ oracle: text, records: text });
    expect(resolve).toHaveBeenCalledTimes(1);
  });

  it("agrees that a cancelled estimate will never come", async () => {
    const { reads } = oracle(
      { tag: "Unavailable", values: undefined },
      { skipped: ["ADV"], vintages: [] },
    );
    expect(await answers(reads, question("Label(ADV)"))).toEqual({
      oracle: "Unavailable",
      records: "Unavailable",
    });
  });

  it("asks again when a figure became final between two reads", async () => {
    const finalizes_at = NOW;
    const fresh = version("ADV", 34n, NOW - 3600n, { status: "Proposed", finalizes_at });
    let clock = NOW - 1n;
    const { reads, resolve } = oracle(ready(fresh), { vintages: [fresh] }, () => clock++);
    const text = `Ready(34, ADV, ${fresh.input.released_at})`;
    expect(await answers(reads, question("FirstPrint"))).toEqual({ oracle: text, records: text });
    expect(resolve).toHaveBeenCalledTimes(2);
  });

  it("reports an answer that the records don't give", async () => {
    const { reads } = oracle(ready(SECOND));
    expect(await answers(reads, question("FirstPrint"))).toEqual({
      oracle: `Ready(43, SECOND, ${SECOND.input.released_at})`,
      records: `Ready(34, ADV, ${ADV.input.released_at})`,
    });
  });
});

describe("describeMarket", () => {
  const record = {
    ...question("FirstPrint"),
    id: 3,
    question: "Was Q3 2026 real GDP growth above 4.0%?",
    cmp: "Gt",
    threshold: "40",
    betting_closes_at: 1_798_000_000,
    resolve_by: 1_799_000_000,
  } as MarketRecord;
  const open = {
    state: { tag: "Open", values: undefined },
    answer: { tag: "NotAsked", values: undefined },
    yes_pool: 500_000_000n,
    no_pool: 505_000_000n,
  } as Pick<Market, "state" | "answer" | "yes_pool" | "no_pool">;

  it("says what an open market waits for", async () => {
    const { lines, ok } = await describeMarket(record, open, oracle(ready(ADV)).reads);
    expect(ok).toBe(true);
    expect(lines).toEqual([
      "#3 Was Q3 2026 real GDP growth above 4.0%?",
      "    US_REAL_GDP_SAAR 20263 FirstPrint Gt 40; betting closes 2026-12-23T04:26:40.000Z, resolve by 2027-01-03T18:13:20.000Z",
      "    state Open, pools YES 50 XLM / NO 50.5 XLM",
      `    ✅ the oracle answers Ready(34, ADV, ${ADV.input.released_at}) now; its records give the same`,
    ]);
  });

  it("says what a settled market settled on, and fails when the oracle's answer isn't what its records give", async () => {
    const settled = {
      ...open,
      state: { tag: "Resolved", values: [{ tag: "Yes", values: undefined }] },
      answer: { tag: "Answered", values: [ready(SECOND)] },
    } as typeof open;
    const { lines, ok } = await describeMarket(record, settled, oracle(ready(SECOND)).reads);
    expect(ok).toBe(false);
    expect(lines[2]).toBe(
      `    state Resolved(Yes), settled on Ready(43, SECOND, ${SECOND.input.released_at}), pools YES 50 XLM / NO 50.5 XLM`,
    );
    expect(lines[3]).toBe(
      `    ❌ the oracle answers Ready(43, SECOND, ${SECOND.input.released_at}) now; its records give Ready(34, ADV, ${ADV.input.released_at})`,
    );
  });

  it("writes contract enums as text", () => {
    expect(enumText({ tag: "Resolved", values: [{ tag: "No", values: undefined }] })).toBe(
      "Resolved(No)",
    );
    expect(enumText({ tag: "Void", values: undefined })).toBe("Void");
    expect(enumText(-13n)).toBe("-13");
  });
});
