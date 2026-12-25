/** How Kalshi and Polymarket settled GDP and jobs, and what their rules say about corrections. */
import { isoSeconds } from "@first-print/core";
import { repoRoot } from "@first-print/watcher";
import { loadLaborIndex } from "../labor-fixtures";
import {
  type KalshiMarket,
  type PolymarketEvent,
  toCancelledEstimate,
  toEvidence,
  toJobsReport,
  toKalshiTotals,
  toOpenQuestions,
  toPolymarketTotals,
} from "../market-evidence";
import {
  type KalshiSeries,
  type RevisionRules,
  termsByTrading,
  toKalshiRules,
  toPolymarketRules,
} from "../revision-rules";
import { KALSHI, json, kalshi, pdfTexts, writeFixture as write } from "../sources";
import { kalshiSeries } from "./kalshi";
import { releases } from "./releases";

const POLYMARKET_EVENTS = "https://gamma-api.polymarket.com/events";
const POLYMARKET = `${POLYMARKET_EVENTS}?slug=`;
/** Polymarket's events on US GDP have at least one of these tags. */
const POLYMARKET_TAGS = ["gdp", "macro-indicators"].map(
  (tag) => `${POLYMARKET_EVENTS}?tag_slug=${tag}`,
);
/**
 * The questions of our markets on the next figures (scripts/next-markets.ts), and when those close.
 */
const OPEN_QUESTIONS = {
  "KXPAYROLLS-26DEC-T75000": "2027-01-08T13:29:00Z",
  "KXGDP-27JAN28-T1.5": "2027-01-28T13:29:00Z",
};

/** Every Polymarket event with one of the tags, closed or open. */
function polymarketTagged(): PolymarketEvent[] {
  const events: PolymarketEvent[] = [];
  for (const url of POLYMARKET_TAGS.flatMap((tag) => [
    `${tag}&closed=true`,
    `${tag}&closed=false`,
  ])) {
    for (
      let page: PolymarketEvent[] = [], offset = 0;
      offset === 0 || page.length === 100;
      offset += 100
    ) {
      page = json<PolymarketEvent[]>(`${url}&limit=100&offset=${offset}&order=id&ascending=true`);
      events.push(...page);
    }
  }
  return events;
}

/** The questions on Q3 2026, Q3 2025 and June 2025, and how much was traded on all of them. */
export async function markets(): Promise<void> {
  const marketUrl = (ticker: string) => `${KALSHI}/historical/markets/${ticker}`;
  const q3 = {
    kalshi: marketUrl("KXGDP-26OCT30-T4.0"),
    polymarket: `${POLYMARKET}us-gdp-growth-in-q3-2026-20260730144539767`,
  };
  const settled = toEvidence(
    {
      url: q3.kalshi,
      body: (await kalshi<{ market: KalshiMarket }>("historical/markets/KXGDP-26OCT30-T4.0"))
        .market,
    },
    { url: q3.polymarket, body: json<PolymarketEvent[]>(q3.polymarket)[0] },
    isoSeconds(),
  );
  const gdp = await kalshiSeries("KXGDP");
  const event = "KXGDP-25OCT30";
  const polymarket = `${POLYMARKET}us-gdp-growth-in-q3-2025`;
  const cancelled = toCancelledEstimate(
    {
      url: `${KALSHI}/events/${event}`,
      marketUrl,
      markets: gdp.markets.filter((m) => m.event_ticker === event),
    },
    { url: polymarket, body: json<PolymarketEvent[]>(polymarket)[0] },
    releases.filter((r) => r.period === 20253),
    isoSeconds(),
  );
  const payrolls = await kalshiSeries("KXPAYROLLS");
  const june = "KXPAYROLLS-25JUN";
  const jobs = toJobsReport(
    {
      url: `${KALSHI}/events/${june}`,
      marketUrl,
      markets: payrolls.markets.filter((m) => m.event_ticker === june),
    },
    loadLaborIndex(repoRoot()).entries.map(({ label, extraction: x }) => ({
      label,
      value: x.ok ? x.value : "not extracted",
    })),
    isoSeconds(),
  );
  const revisions = [
    await kalshiSeries("KXJOBREVISION"),
    await kalshiSeries("KXJOBREVISIONS"),
    await kalshiSeries("KXPAYROLLSREV"),
  ];
  const totals = toKalshiTotals({ gdp, payrolls, revisions }, isoSeconds());
  const onChain = toPolymarketTotals(
    { urls: POLYMARKET_TAGS, events: polymarketTagged() },
    isoSeconds(),
  );
  write("markets/gdp-q3-2026.json", settled);
  write("markets/gdp-q3-2025.json", cancelled);
  write("markets/jobs-june-2025.json", jobs);
  write("markets/kalshi-totals.json", totals);
  write("markets/polymarket-totals.json", onChain);
  console.log(
    `Kalshi ${settled.kalshi.ticker}: ${settled.kalshi.result} at ${settled.kalshi.expiration_value}`,
  );
  console.log(
    `Kalshi ${cancelled.kalshi.event}: ${cancelled.kalshi.markets} markets settled at ${cancelled.kalshi.settled_on}, ${cancelled.kalshi.settled_at}`,
  );
  console.log(
    `Kalshi ${jobs.event}: ${jobs.markets} markets settled at ${jobs.settled_on}, ${jobs.settled_at}`,
  );
  for (const s of [totals.gdp, totals.payrolls])
    console.log(`Kalshi ${s.series}: ${s.markets} markets, ${s.volume_contracts} contracts`);
  console.log(
    `Polymarket: ${onChain.us_gdp.events} events on the advance estimate of US GDP, $${onChain.us_gdp.volume_usd}`,
  );
}

/**
 * Kalshi's markets on the questions that ours ask about the next figures. They can be read until
 * they close.
 */
export async function open(): Promise<void> {
  const found = [];
  for (const [ticker, closesAt] of Object.entries(OPEN_QUESTIONS)) {
    const { market } = await kalshi<{ market: KalshiMarket }>(`markets/${ticker}`);
    found.push({ url: `${KALSHI}/markets/${ticker}`, body: market, closesAt });
  }
  const file = toOpenQuestions(found, isoSeconds());
  write("markets/kalshi-open-questions.json", file);
  for (const q of file.questions)
    console.log(`Kalshi ${q.ticker}: open until ${q.closes_at}, ${q.volume_contracts} contracts`);
}

/**
 * What the terms on two prediction markets say about a result that is corrected later: Kalshi's 200
 * most traded, and Polymarket's 600 largest events of a year.
 */
export async function terms(): Promise<void> {
  const at = isoSeconds();
  const list = "series?include_volume=true";
  const { series } = await kalshi<{ series: KalshiSeries[] }>(list);
  const texts = await pdfTexts(
    termsByTrading(series)
      .slice(0, 200)
      .map((t) => t.url),
  );
  const from = `${Number(at.slice(0, 4)) - 1}${at.slice(4, 10)}`;
  const largest = `${POLYMARKET_EVENTS}?closed=true&order=volume&ascending=false&end_date_min=${from}`;
  const events = [0, 100, 200, 300, 400, 500].flatMap((offset) =>
    json<PolymarketEvent[]>(`${largest}&limit=100&offset=${offset}`),
  );
  const found: RevisionRules = {
    retrieved_at: at,
    kalshi: toKalshiRules({ url: `${KALSHI}/${list}`, series }, texts),
    polymarket: toPolymarketRules({ url: largest, from, events }),
  };
  write("markets/revision-rules.json", found);
  const { leave_out, read, contracts } = found.kalshi;
  const share = ((100 * leave_out.contracts) / contracts).toFixed(1);
  console.log(
    `Kalshi: ${leave_out.terms} of the ${leave_out.terms + read.without.length} terms read leave out later revisions. They cover ${share}% of all trading.`,
  );
  for (const r of found.polymarket.rules)
    console.log(`Polymarket: ${r.events} events with $${r.volume_usd} count ${r.counts}`);
}
