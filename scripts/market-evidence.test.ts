import { describe, expect, it } from "vitest";
import type { Release } from "./feed-history";
import {
  type KalshiMarket,
  type PolymarketEvent,
  sentence,
  toCancelledEstimate,
  toEvidence,
  toJobsReport,
  toKalshiTotals,
  toOpenQuestions,
  toPolymarketTotals,
} from "./market-evidence";

const kalshi: KalshiMarket = {
  ticker: "KX-T4.0",
  event_ticker: "KX",
  title: "Will **real GDP** increase by more than 4.0% in Q3 2026?",
  status: "finalized",
  result: "no",
  strike_type: "greater",
  floor_strike: 4,
  expiration_value: "3.4%",
  rules_primary:
    "If real GDP (as measured by the BEA's Advance Estimate) increases by more than 4.0, then the market resolves to Yes.",
  volume_fp: "10.50",
  close_time: "2026-10-29T12:29:00Z",
  settlement_ts: "2026-10-29T15:18:23Z",
};
const fallback =
  "If the advance estimate is not released, this market will resolve based on the first officially published figure (e.g., the second).";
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
  toEvidence(
    { url: "k", body: { ...kalshi, ...k } },
    { url: "p", body: { ...polymarket, ...p } },
    at,
  );

describe("sentence", () => {
  it("returns the one sentence that begins with the given words", () => {
    expect(sentence("One. If a (first) CPI\nis revised by 1.5, we keep it. Two.", "If a")).toBe(
      "If a (first) CPI is revised by 1.5, we keep it.",
    );
    expect(() => sentence("One. Two.", "If")).toThrow(/one sentence/);
    expect(() => sentence("If a. If b.", "If")).toThrow(/one sentence/);
    expect(() => sentence("If it never ends", "If")).toThrow(/no end/);
  });
});

describe("toEvidence", () => {
  it("keeps the fields that say which estimate counted", () => {
    const e = run();
    expect(e.kalshi).toMatchObject({
      question: "Will real GDP increase by more than 4.0% in Q3 2026?",
      result: "no",
      expiration_value: "3.4%",
    });
    expect(e.polymarket.outcome).toBe("Above 3%?");
    expect(e.polymarket.fallback_rule).toBe(fallback);
    expect(e.retrieved_at).toBe(at);
  });

  it("refuses markets that aren't settled", () => {
    expect(() => run({ status: "active", result: "" })).toThrow(/not settled/);
    expect(() => run({}, { closed: false })).toThrow(/still open/);
    expect(() => toEvidence({ url: "k", body: kalshi }, { url: "p", body: undefined }, at)).toThrow(
      /missing/,
    );
  });

  it("refuses rules it doesn't recognise", () => {
    expect(() => run({ rules_primary: "Resolves on the latest figure." })).toThrow(
      /advance estimate/,
    );
    expect(() => run({}, { description: "Something else." })).toThrow(/one sentence/);
    expect(() => run({}, { markets: [] })).toThrow(/one winning/);
    expect(() => run({ volume_fp: "many" })).toThrow(/volume "many"/);
  });
});

describe("toCancelledEstimate", () => {
  const above = (
    strike: number,
    result: string,
    more: Partial<KalshiMarket> = {},
  ): KalshiMarket => ({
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
  const initial: Release = {
    file: "ini.pdf",
    period: 20253,
    label: "INITIAL",
    figure: "4.3",
    released_at: "2025-12-23T13:30:00Z",
  };
  const pm = {
    ...polymarket,
    description: 'This market will resolve according to the "Advance Estimate" release.',
    closedTime: "2025-12-23T16:40:59Z",
  };
  const cancelled = (markets = event, releases = [initial], p: Partial<PolymarketEvent> = {}) =>
    toCancelledEstimate(
      { url: "e", marketUrl: (t) => `m/${t}`, markets },
      { url: "p", body: { ...pm, ...p } },
      releases,
      at,
    );

  it("finds the market that BEA's first figure would have answered the other way", () => {
    const c = cancelled();
    expect(c.kalshi).toMatchObject({
      event: "KX",
      markets: 2,
      volume_contracts: "21.00",
      settled_on: "3.8",
    });
    expect(c.kalshi.flipped).toMatchObject({
      ticker: "KX-T4",
      source_url: "m/KX-T4",
      above: "4.0",
      result: "no",
      volume_contracts: "10.50",
    });
    expect(c.polymarket.closed_at).toBe("2025-12-23T16:40:59Z");
  });

  it("refuses the case unless Kalshi settled before BEA published any figure for the quarter", () => {
    expect(() => cancelled(event, [{ ...initial, label: "ADV" }])).toThrow(
      /published an advance estimate/,
    );
    expect(() => cancelled(event, [])).toThrow(/advance estimate/);
    expect(() => cancelled(event, [{ ...initial, released_at: "2025-11-24T13:30:00Z" }])).toThrow(
      /after BEA's first figure/,
    );
    expect(() => cancelled([])).toThrow(/no markets/);
  });

  it("refuses an event that didn't settle on one value, or not by its own rule", () => {
    expect(() => cancelled([event[0]!, above(4, "no", { expiration_value: "3.9" })])).toThrow(
      /rest of its event/,
    );
    expect(() => cancelled([event[0]!, above(4, "yes")])).toThrow(/its own value/);
    expect(() => cancelled([above(3.5, "yes")])).toThrow(/found 0/);
    expect(() => cancelled([above(4, "no", { strike_type: "less" })])).toThrow(
      /not an "above" market/,
    );
  });

  it("refuses a Polymarket event with a fallback, or one that settled before the figure", () => {
    expect(() => cancelled(event, [initial], { description: polymarket.description })).toThrow(
      /had a fallback/,
    );
    expect(() => cancelled(event, [initial], { closedTime: "2025-12-01T00:00:00Z" })).toThrow(
      /before BEA's first figure/,
    );
  });
});

const jobs = (above: number, result: string, more: Partial<KalshiMarket> = {}): KalshiMarket => ({
  ...kalshi,
  ticker: `KXJOBS-T${above}`,
  event_ticker: "KXJOBS",
  title: `Will **above ${above}** jobs be added in June 2025?`,
  result,
  floor_strike: above,
  expiration_value: "147,000",
  rules_primary: `If the increase in total non-farm payroll employment is above ${above} as reported by the Bureau of Labor Statistics Monthly Employment Situation Report for the month of June 2025, then the market resolves to Yes.`,
  settlement_ts: "2025-07-03T14:12:14Z",
  ...more,
});

describe("toJobsReport", () => {
  const versions = [
    { label: "FIRST", value: "147" },
    { label: "REV1", value: "14" },
    { label: "BENCH", value: "-20" },
  ];
  const report = (markets: KalshiMarket[], v = versions) =>
    toJobsReport({ url: "e", marketUrl: (t) => `m/${t}`, markets }, v, at);

  it("keeps the market on any growth, which later versions of the figure would have settled the other way", () => {
    expect(report([jobs(0, "yes"), jobs(150000, "no")])).toEqual({
      retrieved_at: at,
      source_url: "e",
      event: "KXJOBS",
      markets: 2,
      volume_contracts: "21.00",
      settled_on: "147,000",
      settled_at: "2025-07-03T14:12:14Z",
      growth: {
        source_url: "m/KXJOBS-T0",
        ticker: "KXJOBS-T0",
        question: "Will above 0 jobs be added in June 2025?",
        rule: jobs(0, "yes").rules_primary,
        result: "yes",
        volume_contracts: "10.50",
      },
    });
  });

  it("refuses anything that doesn't settle on the month's own first report", () => {
    expect(() => report([jobs(150000, "no")])).toThrow(/above 0/);
    expect(() => report([jobs(0, "yes", { status: "active", result: "" })])).toThrow(/not settled/);
    expect(() => report([jobs(0, "yes", { rules_primary: "If more jobs are added" })])).toThrow(
      /does not name/,
    );
    expect(() =>
      report([jobs(0, "yes"), jobs(150000, "no", { expiration_value: "139,000" })]),
    ).toThrow(/rest of its event/);
    expect(() => report([jobs(0, "yes"), jobs(150000, "yes")])).toThrow(
      /did not follow its own value/,
    );
    expect(() => report([jobs(0, "yes", { expiration_value: "about 147,000" })])).toThrow(
      /isn't a number of jobs/,
    );
    expect(() =>
      report(
        [jobs(0, "yes")],
        [
          { label: "FIRST", value: "139" },
          { label: "BENCH", value: "-20" },
        ],
      ),
    ).toThrow(/not on the first report/);
    expect(() =>
      report(
        [jobs(0, "yes")],
        [
          { label: "FIRST", value: "147" },
          { label: "BENCH", value: "20" },
        ],
      ),
    ).toThrow(/same answer/);
  });
});

describe("toKalshiTotals", () => {
  it("adds up each series and the markets whose rule names one version", () => {
    const old = {
      ...kalshi,
      ticker: "OLD",
      rules_primary: "If real GDP increases",
      volume_fp: "0.05",
    };
    const gdp = { url: "g", series: "GDP", markets: [kalshi, old] };
    const payrolls = {
      url: "p",
      series: "JOBS",
      markets: [jobs(0, "yes"), jobs(150000, "no"), old],
    };
    const t = toKalshiTotals(
      { gdp, payrolls, revisions: [{ url: "r", series: "REV", markets: [old] }] },
      at,
    );
    expect(t.gdp).toEqual({
      source_url: "g",
      series: "GDP",
      markets: 2,
      volume_contracts: "10.55",
      advance_estimate: { markets: 1, volume_contracts: "10.50" },
    });
    expect(t.payrolls).toEqual({
      source_url: "p",
      series: "JOBS",
      markets: 3,
      volume_contracts: "21.05",
      own_report: { markets: 2, volume_contracts: "21.00" },
    });
    expect(t.revisions).toEqual([
      { source_url: "r", series: "REV", markets: 1, volume_contracts: "0.05" },
    ]);
    expect(() =>
      toKalshiTotals({ gdp: { ...gdp, markets: [] }, payrolls, revisions: [] }, at),
    ).toThrow(/no markets for GDP/);
  });
});

describe("toPolymarketTotals", () => {
  const rule =
    'This market will resolve according to the "Advance Estimate" release. Any revisions published later will not be considered.';
  const event = (
    slug: string,
    title: string,
    volume: number,
    description = rule,
  ): PolymarketEvent => ({ ...polymarket, slug, title, volume, description });
  const total = (events: PolymarketEvent[]) =>
    toPolymarketTotals({ urls: ["a", "b"], events }, at).us_gdp;

  it("adds up the events on US growth, each once however many tags it has", () => {
    const quarter = event("q", "US GDP growth in Q3 2026?", 10.5);
    const year = event("y", "GDP growth in 2025", 0.25);
    expect(toPolymarketTotals({ urls: ["a", "b"], events: [quarter, year, quarter] }, at)).toEqual({
      retrieved_at: at,
      source_urls: ["a", "b"],
      us_gdp: { events: 2, volume_usd: "10.75" },
    });
  });

  it("leaves out other questions, and rules that don't rule out what BEA changes later", () => {
    const counted = event("q", "Negative GDP growth in Q1 2025?", 1);
    expect(total([counted, event("c", "China GDP growth in Q3 2026?", 100)])).toEqual({
      events: 1,
      volume_usd: "1.00",
    });
    expect(
      total([
        counted,
        event(
          "r",
          "GDP growth in 2024",
          100,
          'This market will resolve according to the "Advance Estimate" release.',
        ),
      ]).events,
    ).toBe(1);
    expect(
      total([
        counted,
        event("l", "GDP growth in 2024", 100, "Later revisions will not be considered."),
      ]).events,
    ).toBe(1);
    expect(() => total([event("c", "China GDP growth in Q3 2026?", 100)])).toThrow(
      /lists no events/,
    );
  });
});

describe("toOpenQuestions", () => {
  const closes = "2027-01-28T13:29:00Z";
  const waiting: KalshiMarket = {
    ...kalshi,
    status: "active",
    result: "",
    expiration_value: "",
    close_time: closes,
    floor_strike: 1.5,
  };
  const open = (k: Partial<KalshiMarket> = {}) =>
    toOpenQuestions([{ url: "k", body: { ...waiting, ...k }, closesAt: closes }], at);

  it("keeps the question, its rule and what has been traded", () => {
    expect(open()).toEqual({
      retrieved_at: at,
      questions: [
        {
          source_url: "k",
          ticker: "KX-T4.0",
          question: "Will real GDP increase by more than 4.0% in Q3 2026?",
          rule: waiting.rules_primary,
          above: "1.5",
          closes_at: closes,
          volume_contracts: "10.50",
        },
      ],
    });
  });

  it("refuses a market that has closed, waits for another release, or doesn't name the first version", () => {
    expect(() => open({ status: "finalized" })).toThrow(/is not open/);
    expect(() => open({ close_time: "2027-02-25T13:29:00Z" })).toThrow(/closes at 2027-02-25/);
    expect(() =>
      open({
        rules_primary: "If real GDP increases by more than 1.5, then the market resolves to Yes.",
      }),
    ).toThrow(/first version/);
    expect(() => open({ strike_type: "between" })).toThrow(/more than a figure/);
    expect(() => toOpenQuestions([{ url: "k", body: undefined, closesAt: closes }], at)).toThrow(
      /k is not open/,
    );
  });
});
