/**
 * What fixtures/markets/stellar-demand.json holds: what the Stellar Development Foundation quoted
 * as uses for the Commerce Department's postings, and how much government debt has tokens on
 * Stellar by a quarterly report's count. Every number is read out of the sentence stored next to
 * it. Refuses sources that don't say it.
 */
import { htmlToText } from "@first-print/core/extract-html";
import { sentence } from "./market-evidence";

export interface StellarDemand {
  retrieved_at: string;
  /**
   * The foundation's post on Commerce's first posting. The two sentences on uses are its quotation
   * of Cointelegraph.
   */
  postings: { source_url: string; date: string; available: string; uses: string; also: string };
  /** Tokens on Stellar for government debt when the quarter closed. */
  debt: {
    source_url: string;
    sha256: string;
    quarter: string;
    us: { quote: string; usd_millions: number };
    other: { quote: string; usd_millions: number };
  };
}

export interface DemandSources {
  post: { url: string; html: string };
  report: { url: string; sha256: string; text: string };
}

const CITED = [
  "prediction markets for macroeconomic developments",
  "tokenized government bonds",
] as const;

/** "$1.12 billion" or "$319 million", in millions. */
function amount(quote: string, re: RegExp): number {
  const [, figure, unit] = re.exec(quote) ?? [];
  if (!figure || !unit) throw new Error(`"${quote}" doesn't read as expected`);
  return Math.round(Number(figure) * (unit === "billion" ? 1000 : 1));
}

export function toStellarDemand(
  { post, report }: DemandSources,
  retrievedAt: string,
): StellarDemand {
  const day = /<time[^>]*\bdatetime="(\d{4}-\d{2}-\d{2})T/i.exec(post.html)?.[1];
  if (!day) throw new Error(`${post.url} has no date`);
  // Without the closing mark of a quotation, its last sentence ends where the next one starts.
  const text = htmlToText(post.html).replaceAll(".”", ".");
  const uses = sentence(text, "These include automated trading strategies");
  const also = sentence(text, "Stablecoins, tokenized government bonds,");
  if (!uses.includes(CITED[0]) || !also.includes(CITED[1]))
    throw new Error(`${post.url} names other uses`);

  // The report breaks "non-US" at its hyphen.
  const flat = report.text.replace(/\bnon-\s+US\b/g, "non-US");
  const quarter = /\b(Q[1-4] 20\d\d) QUARTERLY REPORT\b/.exec(flat.replace(/\s+/g, " "))?.[1];
  if (!quarter) throw new Error(`${report.url} doesn't say which quarter it covers`);
  const us = sentence(flat, "At quarter close, active strategies were");
  const other = sentence(flat, "Private credit stood at");
  return {
    retrieved_at: retrievedAt,
    postings: {
      source_url: post.url,
      date: day,
      available: sentence(text, "Having this data onchain"),
      uses,
      also,
    },
    debt: {
      source_url: report.url,
      sha256: report.sha256,
      quarter,
      us: {
        quote: us,
        usd_millions: amount(us, /\bUS Treasury debt at \$(\d+(?:\.\d+)?) (million|billion)\b/),
      },
      other: {
        quote: other,
        usd_millions: amount(
          other,
          /\bnon-US government debt held \$(\d+(?:\.\d+)?) (million|billion)\b/,
        ),
      },
    },
  };
}
