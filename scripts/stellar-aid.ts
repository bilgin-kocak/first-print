/**
 * What fixtures/cases/aid-on-stellar.json holds: aid that the UN's refugee agency already pays in
 * USDC on Stellar, as a paper of the CALP Network, the aid sector's association for cash payments,
 * reports it. Every number is read out of the sentence quoted next to it. Refuses a paper that
 * doesn't say it.
 */
import { sentence } from "./market-evidence";
import type { Paper, Quote } from "./storm-bond";

export interface StellarAid {
  retrieved_at: string;
  usd_millions: number;
  households: number;
  /** The year the payments began. */
  since: number;
  country: string;
  quotes: { start: Quote; token: Quote; paid: Quote };
}

export function toStellarAid(paper: Paper, retrievedAt: string): StellarAid {
  // The reader leaves a space where the paper breaks a word at its own hyphen.
  const text = paper.text.replace(/\s+/g, " ").replace(/(\w-) (?=[a-z])/g, "$1");
  const quote = (start: string): Quote => ({
    source_url: paper.url,
    sha256: paper.sha256,
    quote: sentence(text, start),
  });
  const start = quote("In December 2022, UNHCR launched a blockchain-based");
  const token = quote("Recipients receive USDC");
  const paid = quote("By year two, UNHCR had disbursed");
  const [, year, country] =
    /^In \w+ (\d{4}), UNHCR launched .* program in (\w+) using the Stellar Aid Assist platform\.$/.exec(
      start.quote,
    ) ?? [];
  const [, millions, households] =
    /disbursed USD (\d+\.\d) million to ([\d,]+) households\.$/.exec(paid.quote) ?? [];
  if (!country || !households) throw new Error("the paper doesn't read as expected");
  return {
    retrieved_at: retrievedAt,
    usd_millions: Number(millions),
    households: Number(households.replace(",", "")),
    since: Number(year),
    country,
    quotes: { start, token, paid },
  };
}
