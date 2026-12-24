import { describe, expect, it } from "vitest";
import type { Release } from "./feed-history";
import { type KalshiMarket, type PolymarketEvent, sentence, toCancelledEstimate, toEvidence, toKalshiTotals } from "./market-evidence";

const kalshi: KalshiMarket = {
  ticker: "KX-T4.0",
  event_ticker: "KX",
  title: "Will **real GDP** increase by more than 4.0% in Q3 2026?",
  status: "finalized",
  result: "no",
  strike_type: "greater",
  floor_strike: 4,
  expiration_value: "3.4%",
  rules_primary: "If real GDP (as measured by the BEA's Advance Estimate) increases by more than 4.0, then the market resolves to Yes.",
  volume_fp: "10.50",
  close_time: "2026-10-29T12:29:00Z",
  settlement_ts: "2026-10-29T15:18:23Z",
};
const fallback = "If the advance estimate is not released, this market will resolve based on the first officially published figure (e.g., the second).";
const polymarket: PolymarketEvent = {
  slug: "us-gdp",
  title: "US GDP growth in Q3 2026?",
  description: `This market will resolve according to the "Advance Estimate" release. Data may be revised.\n\n${fallback}`,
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

describe("sentence", () => {
  it("returns the one sentence that begins with the given words", () => {
    expect(sentence("One. If a (first) CPI\nis revised by 1.5, we keep it. Two.", "If a")).toBe("If a (first) CPI is revised by 1.5, we keep it.");
    expect(() => sentence("One. Two.", "If")).toThrow(/one sentence/);
    expect(() => sentence("If a. If b.", "If")).toThrow(/one sentence/);
    expect(() => sentence("If it never ends", "If")).toThrow(/no end/);
  });
});

describe("toEvidence", () => {
  it("keeps the fields that say which estimate counted", () => {
    const e = run();
    expect(e.kalshi).toMatchObject({ question: "Will real GDP increase by more than 4.0% in Q3 2026?", result: "no", expiration_value: "3.4%" });
    expect(e.polymarket.outcome).toBe("Above 3%?");
    expect(e.polymarket.fallback_rule).toBe(fallback);
    expect(e.retrieved_at).toBe(at);
  });

  it("refuses markets that aren't settled", () => {
    expect(() => run({ status: "active", result: "" })).toThrow(/not settled/);
    expect(() => run({}, { closed: false })).toThrow(/still open/);
    expect(() => toEvidence({ url: "k", body: kalshi }, { url: "p", body: undefined }, at)).toThrow(/missing/);
  });

  it("refuses rules it doesn't recognise", () => {
    expect(() => run({ rules_primary: "Resolves on the latest figure." })).toThrow(/advance estimate/);
    expect(() => run({}, { description: "Something else." })).toThrow(/one sentence/);
    expect(() => run({}, { markets: [] })).toThrow(/one winning/);
    expect(() => run({ volume_fp: "many" })).toThrow(/volume "many"/);
  });
});

describe("toCancelledEstimate", () => {
  const above = (strike: number, result: string, more: Partial<KalshiMarket> = {}): KalshiMarket => ({
    ...kalshi,
    ticker: `KX-T${strike}`,
    floor_strike: strike,
    result,
    expiration_value: "3.8",
    close_time: "2025-10-30T12:29:00Z",
    settlement_ts: "2025-11-24T20:42:33Z",
    ...more,
  });
  const event = [above(3.5, "yes"), above(4, "no")];
  const initial: Release = { file: "ini.pdf", period: 20253, label: "INITIAL", figure: "4.3", released_at: "2025-12-23T13:30:00Z" };
  const pm = { ...polymarket, description: 'This market will resolve according to the "Advance Estimate" release.', closedTime: "2025-12-23T16:40:59Z" };
  const cancelled = (markets = event, releases = [initial], p: Partial<PolymarketEvent> = {}) =>
    toCancelledEstimate({ url: "e", marketUrl: (t) => `m/${t}`, markets }, { url: "p", body: { ...pm, ...p } }, releases, at);

  it("finds the market that BEA's first figure would have answered the other way", () => {
    const c = cancelled();
    expect(c.kalshi).toMatchObject({ event: "KX", markets: 2, volume_contracts: "21.00", settled_on: "3.8" });
    expect(c.kalshi.flipped).toMatchObject({ ticker: "KX-T4", source_url: "m/KX-T4", above: "4.0", result: "no", volume_contracts: "10.50" });
    expect(c.polymarket.closed_at).toBe("2025-12-23T16:40:59Z");
  });

  it("refuses the case unless Kalshi settled before BEA published any figure for the quarter", () => {
    expect(() => cancelled(event, [{ ...initial, label: "ADV" }])).toThrow(/published an advance estimate/);
    expect(() => cancelled(event, [])).toThrow(/advance estimate/);
    expect(() => cancelled(event, [{ ...initial, released_at: "2025-11-24T13:30:00Z" }])).toThrow(/after BEA's first figure/);
    expect(() => cancelled([])).toThrow(/no markets/);
  });

  it("refuses an event that didn't settle on one value, or not by its own rule", () => {
    expect(() => cancelled([event[0]!, above(4, "no", { expiration_value: "3.9" })])).toThrow(/rest of its event/);
    expect(() => cancelled([event[0]!, above(4, "yes")])).toThrow(/its own value/);
    expect(() => cancelled([above(3.5, "yes")])).toThrow(/found 0/);
    expect(() => cancelled([above(4, "no", { strike_type: "less" })])).toThrow(/not an "above" market/);
  });

  it("refuses a Polymarket event with a fallback, or one that settled before the figure", () => {
    expect(() => cancelled(event, [initial], { description: polymarket.description })).toThrow(/had a fallback/);
    expect(() => cancelled(event, [initial], { closedTime: "2025-12-01T00:00:00Z" })).toThrow(/before BEA's first figure/);
  });
});

describe("toKalshiTotals", () => {
  it("adds up each series and the GDP markets that name the advance estimate", () => {
    const old = { ...kalshi, ticker: "OLD", rules_primary: "If real GDP increases", volume_fp: "0.05" };
    const t = toKalshiTotals([{ url: "g", series: "GDP", markets: [kalshi, old] }, { url: "r", series: "REV", markets: [old] }], at);
    expect(t.gdp).toEqual({ source_url: "g", series: "GDP", markets: 2, volume_contracts: "10.55", advance_estimate: { markets: 1, volume_contracts: "10.50" } });
    expect(t.revisions).toEqual([{ source_url: "r", series: "REV", markets: 1, volume_contracts: "0.05" }]);
    expect(() => toKalshiTotals([{ url: "g", series: "GDP", markets: [] }], at)).toThrow(/no markets for GDP/);
    expect(() => toKalshiTotals([], at)).toThrow(/no Kalshi series/);
  });
});
