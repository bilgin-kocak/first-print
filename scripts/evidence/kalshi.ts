/** Reads all markets of a series from Kalshi's public API. */
import type { KalshiMarket } from "../market-evidence";
import { KALSHI, kalshi } from "../sources";

export interface SeriesMarkets {
  url: string;
  series: string;
  markets: KalshiMarket[];
}
const seriesRead = new Map<string, SeriesMarkets>();

/** Every market of a Kalshi series. Settled ones move from /markets to /historical/markets. */
export async function kalshiSeries(series: string): Promise<SeriesMarkets> {
  const read = seriesRead.get(series);
  if (read) return read;
  const markets = new Map<string, KalshiMarket>();
  for (const path of ["historical/markets", "markets"]) {
    let cursor = "";
    do {
      const page = await kalshi<{ markets: KalshiMarket[]; cursor?: string }>(
        `${path}?series_ticker=${series}&limit=1000${cursor && `&cursor=${encodeURIComponent(cursor)}`}`,
      );
      for (const m of page.markets) markets.set(m.ticker, m);
      cursor = page.markets.length ? (page.cursor ?? "") : "";
    } while (cursor);
  }
  const found = {
    url: `${KALSHI}/historical/markets?series_ticker=${series}`,
    series,
    markets: [...markets.values()],
  };
  seriesRead.set(series, found);
  return found;
}
