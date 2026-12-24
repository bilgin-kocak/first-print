/**
 * What fixtures/markets/gdp-q3-2026.json holds: the fields of two settled
 * public markets that say which GDP estimate counted. Refuses anything that
 * isn't settled or doesn't name the advance estimate, instead of guessing.
 */
export interface KalshiMarket {
  ticker: string;
  title: string;
  status: string;
  result: string;
  expiration_value: string;
  rules_primary: string;
  volume_fp: string;
  settlement_ts: string;
}

export interface PolymarketEvent {
  slug: string;
  title: string;
  description: string;
  closed: boolean;
  closedTime: string;
  volume: number;
  markets: Array<{ question: string; outcomes: string; outcomePrices: string }>;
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
  polymarket: {
    source_url: string;
    page_url: string;
    slug: string;
    question: string;
    rule: string;
    fallback_rule: string;
    outcome: string;
    volume_usd: string;
    closed_at: string;
  };
}

function sentence(text: string, start: RegExp): string {
  const s = text.split(/(?<=\.)\s+(?=[A-Z])/).filter((x) => start.test(x));
  if (s.length !== 1) throw new Error(`expected one sentence matching ${start}, found ${s.length}`);
  return s[0]!.trim();
}

export function toEvidence(
  k: { url: string; body: KalshiMarket },
  p: { url: string; body: PolymarketEvent | undefined },
  retrievedAt: string,
): MarketEvidence {
  const m = k.body;
  if (m.status !== "finalized" || (m.result !== "yes" && m.result !== "no")) throw new Error(`Kalshi ${m.ticker} is not settled`);
  if (!/Advance Estimate/.test(m.rules_primary)) throw new Error(`Kalshi ${m.ticker} does not name the advance estimate`);
  const e = p.body;
  if (!e?.closed) throw new Error("the Polymarket event is missing or still open");
  const won = e.markets.filter((x) => {
    const yes = (JSON.parse(x.outcomes) as string[]).indexOf("Yes");
    return (JSON.parse(x.outcomePrices) as string[])[yes] === "1";
  });
  if (won.length !== 1) throw new Error(`expected one winning Polymarket bracket, found ${won.length}`);
  return {
    retrieved_at: retrievedAt,
    kalshi: {
      source_url: k.url,
      ticker: m.ticker,
      question: m.title.replace(/\*\*/g, ""),
      rule: m.rules_primary,
      result: m.result,
      expiration_value: m.expiration_value,
      volume_contracts: m.volume_fp,
      settled_at: m.settlement_ts,
    },
    polymarket: {
      source_url: p.url,
      page_url: `https://polymarket.com/event/${e.slug}`,
      slug: e.slug,
      question: e.title,
      rule: sentence(e.description, /^This market will resolve according to/),
      fallback_rule: sentence(e.description, /^If the advance estimate is not released/),
      outcome: won[0]!.question,
      volume_usd: e.volume.toFixed(2),
      closed_at: e.closedTime,
    },
  };
}
