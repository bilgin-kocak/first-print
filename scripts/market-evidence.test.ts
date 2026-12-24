import { describe, expect, it } from "vitest";
import { type KalshiMarket, type PolymarketEvent, toEvidence } from "./market-evidence";

const kalshi: KalshiMarket = {
  ticker: "KX-T4.0",
  title: "Will **real GDP** increase by more than 4.0% in Q3 2026?",
  status: "finalized",
  result: "no",
  expiration_value: "3.4%",
  rules_primary: "If real GDP (as measured by the BEA's Advance Estimate) increases by more than 4.0, then the market resolves to Yes.",
  volume_fp: "10.50",
  settlement_ts: "2026-10-29T15:18:23Z",
};
const polymarket: PolymarketEvent = {
  slug: "us-gdp",
  title: "US GDP growth in Q3 2026?",
  description:
    'This market will resolve according to the "Advance Estimate" release. Data may be revised.\n\nIf the advance estimate is not released, this market will resolve based on the first officially published figure (e.g., the second).',
  closed: true,
  closedTime: "2026-10-29T14:33:37Z",
  volume: 99.5,
  markets: [
    { question: "Below 3%?", outcomes: '["Yes","No"]', outcomePrices: '["0","1"]' },
    { question: "Above 3%?", outcomes: '["Yes","No"]', outcomePrices: '["1","0"]' },
  ],
};
const at = "2026-12-24T00:00:00Z";
const run = (k: Partial<KalshiMarket> = {}, p: Partial<PolymarketEvent> = {}) =>
  toEvidence({ url: "k", body: { ...kalshi, ...k } }, { url: "p", body: { ...polymarket, ...p } }, at);

describe("toEvidence", () => {
  it("keeps the fields that say which estimate counted", () => {
    const e = run();
    expect(e.kalshi).toMatchObject({ question: "Will real GDP increase by more than 4.0% in Q3 2026?", result: "no", expiration_value: "3.4%" });
    expect(e.polymarket.outcome).toBe("Above 3%?");
    expect(e.polymarket.fallback_rule).toMatch(/^If the advance estimate is not released, .*second\)\.$/);
    expect(e.retrieved_at).toBe(at);
  });

  it("refuses markets that aren't settled", () => {
    expect(() => run({ status: "active", result: "" })).toThrow(/not settled/);
    expect(() => run({}, { closed: false })).toThrow(/still open/);
    expect(() => toEvidence({ url: "k", body: kalshi }, { url: "p", body: undefined }, at)).toThrow(/missing/);
  });

  it("refuses rules it doesn't recognise", () => {
    expect(() => run({ rules_primary: "Resolves on the latest figure." })).toThrow(/advance estimate/);
    expect(() => run({}, { description: "Something else." })).toThrow(/expected one sentence/);
    expect(() => run({}, { markets: [] })).toThrow(/one winning/);
  });
});
