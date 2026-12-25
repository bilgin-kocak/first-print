/**
 * What fixtures/markets/ holds: how public prediction markets worded and
 * settled their GDP questions. Refuses anything that isn't settled or doesn't
 * read as expected, instead of guessing.
 */
import type { Release } from "./feed-history";

export interface KalshiMarket {
  ticker: string;
  event_ticker: string;
  title: string;
  status: string;
  result: string;
  strike_type: string;
  floor_strike?: number;
  expiration_value: string;
  rules_primary: string;
  volume_fp: string;
  close_time: string;
  settlement_ts: string;
}

export interface PolymarketEvent {
  slug: string;
  title: string;
  description: string;
  closed: boolean;
  closedTime: string;
  volume: number;
  markets: Array<{
    question: string;
    description?: string;
    outcomes: string;
    outcomePrices: string;
  }>;
}

export interface PolymarketTotals {
  retrieved_at: string;
  source_urls: string[];
  /**
   * Events on US growth whose rule names BEA's advance estimate and rules out what BEA changes
   * later. The volume is Polymarket's own count.
   */
  us_gdp: { events: number; volume_usd: string };
}

export interface MarketEvidence {
  retrieved_at: string;
  kalshi: {
    source_url: string;
    ticker: string;
    question: string;
    rule: string;
    result: "yes" | "no";
    expiration_value: string;
    volume_contracts: string;
    settled_at: string;
  };
  polymarket: PolymarketOutcome & { fallback_rule: string };
}

interface PolymarketOutcome {
  source_url: string;
  page_url: string;
  slug: string;
  question: string;
  rule: string;
  outcome: string;
  volume_usd: string;
  closed_at: string;
}

/** Markets that named an estimate BEA then cancelled. */
export interface CancelledEstimate {
  retrieved_at: string;
  kalshi: {
    source_url: string;
    event: string;
    markets: number;
    volume_contracts: string;
    closed_at: string;
    settled_at: string;
    settled_on: string;
    /** The one market whose answer BEA's first figure would have changed. */
    flipped: {
      source_url: string;
      ticker: string;
      question: string;
      rule: string;
      above: string;
      result: "yes" | "no";
      volume_contracts: string;
    };
  };
  polymarket: PolymarketOutcome;
}

/**
 * Markets on one month's jobs that paid on its first report, while the latest one gives the other
 * answer.
 */
export interface JobsReport {
  retrieved_at: string;
  source_url: string;
  event: string;
  markets: number;
  volume_contracts: string;
  settled_on: string;
  settled_at: string;
  /** The market on whether there was any growth. */
  growth: {
    source_url: string;
    ticker: string;
    question: string;
    rule: string;
    result: "yes" | "no";
    volume_contracts: string;
  };
}

export interface KalshiTotals {
  retrieved_at: string;
  gdp: SeriesTotal & { advance_estimate: { markets: number; volume_contracts: string } };
  /**
   * Jobs markets whose rule names the month's own report. Revisions only appear in later reports.
   */
  payrolls: SeriesTotal & { own_report: { markets: number; volume_contracts: string } };
  /** Series whose markets are on the size of a revision itself. */
  revisions: SeriesTotal[];
}

/**
 * Open markets on the questions that the live markets ask too (PLAN C33). Their rules name the
 * first version only.
 */
export interface OpenQuestions {
  retrieved_at: string;
  questions: Array<{
    source_url: string;
    ticker: string;
    question: string;
    rule: string;
    above: string;
    closes_at: string;
    volume_contracts: string;
  }>;
}

interface SeriesTotal {
  source_url: string;
  series: string;
  markets: number;
  volume_contracts: string;
}

/** The one sentence of a text that begins with `start`. */
export function sentence(text: string, start: string): string {
  const flat = text.replace(/\s+/g, " ");
  const at = flat.indexOf(start);
  if (at < 0 || flat.indexOf(start, at + 1) >= 0)
    throw new Error(`expected one sentence that begins with "${start}"`);
  const rest = flat.slice(at);
  const end = /\.(?= [A-Z(]| ?$)/.exec(rest);
  if (!end) throw new Error(`the sentence that begins with "${start}" has no end`);
  return rest.slice(0, end.index + 1);
}

const namesAdvance = (m: KalshiMarket) => /Advance Estimate/.test(m.rules_primary);
const namesOwnReport = (m: KalshiMarket) =>
  /as reported by the Bureau of Labor Statistics Monthly Employment Situation Report for the month of [A-Z][a-z]+ \d{4}\b/.test(
    m.rules_primary,
  );
const plain = (title: string) => title.replace(/\*\*/g, "");

/** Kalshi writes a volume as a decimal string: "107642.94". */
export function volume(markets: readonly KalshiMarket[]): string {
  const cents = markets.map((m) => {
    if (!/^\d+\.\d\d$/.test(m.volume_fp))
      throw new Error(`Kalshi ${m.ticker} has volume "${m.volume_fp}"`);
    return BigInt(m.volume_fp.replace(".", ""));
  });
  const digits = cents
    .reduce((t, c) => t + c, 0n)
    .toString()
    .padStart(3, "0");
  return `${digits.slice(0, -2)}.${digits.slice(-2)}`;
}

function settledResult(
  m: KalshiMarket,
  names = namesAdvance,
  version = "the advance estimate",
): "yes" | "no" {
  if (m.status !== "finalized" || (m.result !== "yes" && m.result !== "no"))
    throw new Error(`Kalshi ${m.ticker} is not settled`);
  if (!names(m)) throw new Error(`Kalshi ${m.ticker} does not name ${version}`);
  return m.result;
}

function settledEvent(p: { url: string; body: PolymarketEvent | undefined }): PolymarketOutcome {
  const e = p.body;
  if (!e?.closed) throw new Error("the Polymarket event is missing or still open");
  const won = e.markets.filter((x) => {
    const yes = (JSON.parse(x.outcomes) as string[]).indexOf("Yes");
    return (JSON.parse(x.outcomePrices) as string[])[yes] === "1";
  });
  if (won.length !== 1)
    throw new Error(`expected one winning Polymarket bracket, found ${won.length}`);
  return {
    source_url: p.url,
    page_url: `https://polymarket.com/event/${e.slug}`,
    slug: e.slug,
    question: e.title,
    rule: sentence(e.description, "This market will resolve according to"),
    outcome: won[0]!.question,
    volume_usd: e.volume.toFixed(2),
    closed_at: e.closedTime,
  };
}

const NO_ADVANCE = "If the advance estimate is not released";

export function toEvidence(
  k: { url: string; body: KalshiMarket },
  p: { url: string; body: PolymarketEvent | undefined },
  retrievedAt: string,
): MarketEvidence {
  const m = k.body;
  const result = settledResult(m);
  return {
    retrieved_at: retrievedAt,
    kalshi: {
      source_url: k.url,
      ticker: m.ticker,
      question: plain(m.title),
      rule: m.rules_primary,
      result,
      expiration_value: m.expiration_value,
      volume_contracts: volume([m]),
      settled_at: m.settlement_ts,
    },
    polymarket: { ...settledEvent(p), fallback_rule: sentence(p.body!.description, NO_ADVANCE) },
  };
}

/**
 * `releases` are BEA's estimates of the quarter the markets asked about, oldest first. Refuses the
 * case unless the advance estimate never came out and Kalshi settled before BEA published any
 * figure for the quarter.
 */
export function toCancelledEstimate(
  k: { url: string; marketUrl: (ticker: string) => string; markets: readonly KalshiMarket[] },
  p: { url: string; body: PolymarketEvent | undefined },
  releases: readonly Release[],
  retrievedAt: string,
): CancelledEstimate {
  const [first] = releases;
  if (!first || releases.some((r) => r.label === "ADV"))
    throw new Error("BEA published an advance estimate for this quarter");
  const [any] = k.markets;
  if (!any) throw new Error("the Kalshi event has no markets");
  for (const m of k.markets) {
    settledResult(m);
    if (
      m.event_ticker !== any.event_ticker ||
      m.expiration_value !== any.expiration_value ||
      m.settlement_ts !== any.settlement_ts
    ) {
      throw new Error(`Kalshi ${m.ticker} did not settle with the rest of its event`);
    }
  }
  if (Date.parse(any.settlement_ts) >= Date.parse(first.released_at))
    throw new Error("Kalshi settled after BEA's first figure");
  const above = (value: string, m: KalshiMarket) => {
    if (m.strike_type !== "greater" || m.floor_strike === undefined || !/^-?\d+\.\d$/.test(value)) {
      throw new Error(`Kalshi ${m.ticker} is not an "above" market on a one-decimal figure`);
    }
    return Number(value) > m.floor_strike;
  };
  const flipped = k.markets.filter((m) => {
    if (above(any.expiration_value, m) !== (m.result === "yes"))
      throw new Error(`Kalshi ${m.ticker} did not follow its own value`);
    return above(first.figure, m) !== (m.result === "yes");
  });
  if (flipped.length !== 1)
    throw new Error(`expected one market whose answer changes, found ${flipped.length}`);
  const [f] = flipped as [KalshiMarket];
  if (p.body?.description.includes(NO_ADVANCE))
    throw new Error("the Polymarket event had a fallback rule");
  const polymarket = settledEvent(p);
  if (new Date(polymarket.closed_at) <= new Date(first.released_at))
    throw new Error("Polymarket settled before BEA's first figure");
  return {
    retrieved_at: retrievedAt,
    kalshi: {
      source_url: k.url,
      event: any.event_ticker,
      markets: k.markets.length,
      volume_contracts: volume(k.markets),
      closed_at: any.close_time,
      settled_at: any.settlement_ts,
      settled_on: any.expiration_value,
      flipped: {
        source_url: k.marketUrl(f.ticker),
        ticker: f.ticker,
        question: plain(f.title),
        rule: f.rules_primary,
        above: f.floor_strike!.toFixed(1),
        result: f.result as "yes" | "no",
        volume_contracts: volume([f]),
      },
    },
    polymarket,
  };
}

/**
 * `versions` are the month's official figures in thousands, oldest first. Refuses the case unless
 * Kalshi settled on the first one and the latest one gives the other answer.
 */
export function toJobsReport(
  k: { url: string; marketUrl: (ticker: string) => string; markets: readonly KalshiMarket[] },
  versions: ReadonlyArray<{ label: string; value: string }>,
  retrievedAt: string,
): JobsReport {
  const growth = k.markets.find((m) => m.floor_strike === 0);
  if (!growth) throw new Error("the Kalshi event has no market on growth above 0");
  const settledOn = growth.expiration_value;
  if (!/^-?\d{1,3}(,?\d{3})*$/.test(settledOn))
    throw new Error(`"${settledOn}" isn't a number of jobs`);
  const figure = Number(settledOn.replace(/,/g, ""));
  for (const m of k.markets) {
    const result = settledResult(m, namesOwnReport, "the month's own report");
    if (m.event_ticker !== growth.event_ticker || m.expiration_value !== settledOn)
      throw new Error(`Kalshi ${m.ticker} did not settle with the rest of its event`);
    if (
      m.strike_type !== "greater" ||
      m.floor_strike === undefined ||
      figure > m.floor_strike !== (result === "yes")
    ) {
      throw new Error(`Kalshi ${m.ticker} did not follow its own value`);
    }
  }
  const [first, last] = [versions[0], versions.at(-1)].map((v) => Number(v?.value) * 1000) as [
    number,
    number,
  ];
  if (figure !== first) throw new Error(`Kalshi settled on ${settledOn}, not on the first report`);
  if (last > 0 === figure > 0) throw new Error("the latest figure gives the same answer");
  return {
    retrieved_at: retrievedAt,
    source_url: k.url,
    event: growth.event_ticker,
    markets: k.markets.length,
    volume_contracts: volume(k.markets),
    settled_on: settledOn,
    settled_at: growth.settlement_ts,
    growth: {
      source_url: k.marketUrl(growth.ticker),
      ticker: growth.ticker,
      question: plain(growth.title),
      rule: growth.rules_primary,
      result: growth.result as "yes" | "no",
      volume_contracts: volume([growth]),
    },
  };
}

interface KalshiSeries {
  url: string;
  series: string;
  markets: readonly KalshiMarket[];
}

export function toKalshiTotals(
  s: { gdp: KalshiSeries; payrolls: KalshiSeries; revisions: readonly KalshiSeries[] },
  retrievedAt: string,
): KalshiTotals {
  const total = ({ url, series, markets }: KalshiSeries): SeriesTotal => {
    if (markets.length === 0) throw new Error(`Kalshi lists no markets for ${series}`);
    return { source_url: url, series, markets: markets.length, volume_contracts: volume(markets) };
  };
  const only = (markets: readonly KalshiMarket[]) => ({
    markets: markets.length,
    volume_contracts: volume(markets),
  });
  return {
    retrieved_at: retrievedAt,
    gdp: { ...total(s.gdp), advance_estimate: only(s.gdp.markets.filter(namesAdvance)) },
    payrolls: { ...total(s.payrolls), own_report: only(s.payrolls.markets.filter(namesOwnReport)) },
    revisions: s.revisions.map(total),
  };
}

/**
 * Events on US growth in a quarter or a year, by the titles Polymarket gives them. The tags also
 * hold other countries and other questions.
 */
const US_GDP =
  /^(US GDP growth in Q[1-4] 20\d\d\?|GDP growth in 20\d\d|Negative GDP growth in (Q[1-4] )?20\d\d\?|\d+% GDP contraction in Q[1-4] 20\d\d\?)$/;

const firstOnly = (rule: string) =>
  /advance estimate/i.test(rule) && /\brevisions\b[^.]*\bwill not be considered\b/.test(rule);

export function toPolymarketTotals(
  p: { urls: readonly string[]; events: readonly PolymarketEvent[] },
  retrievedAt: string,
): PolymarketTotals {
  const bySlug = new Map(p.events.map((e) => [e.slug, e]));
  const events = [...bySlug.values()].filter(
    (e) => US_GDP.test(e.title.trim()) && firstOnly(e.description),
  );
  if (events.length === 0)
    throw new Error("Polymarket lists no events on the advance estimate of US GDP");
  return {
    retrieved_at: retrievedAt,
    source_urls: [...p.urls],
    us_gdp: {
      events: events.length,
      volume_usd: events.reduce((sum, e) => sum + Number(e.volume ?? 0), 0).toFixed(2),
    },
  };
}

/**
 * `closesAt` is when our market on the question closes. Kalshi's has to close at the same minute,
 * or it waits for another release.
 */
export function toOpenQuestions(
  found: ReadonlyArray<{ url: string; body: KalshiMarket | undefined; closesAt: string }>,
  now: string,
): OpenQuestions {
  return {
    retrieved_at: now,
    questions: found.map(({ url, body: m, closesAt }) => {
      if (m?.status !== "active") throw new Error(`Kalshi ${m?.ticker ?? url} is not open`);
      if (!namesAdvance(m) && !namesOwnReport(m))
        throw new Error(`Kalshi ${m.ticker} does not name the first version`);
      if (m.strike_type !== "greater" || m.floor_strike === undefined)
        throw new Error(`Kalshi ${m.ticker} does not ask for more than a figure`);
      if (m.close_time !== closesAt)
        throw new Error(`Kalshi ${m.ticker} closes at ${m.close_time}, not ${closesAt}`);
      return {
        source_url: url,
        ticker: m.ticker,
        question: plain(m.title),
        rule: m.rules_primary,
        above: String(m.floor_strike),
        closes_at: m.close_time,
        volume_contracts: volume([m]),
      };
    }),
  };
}
