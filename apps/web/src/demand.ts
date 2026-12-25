/**
 * What already depends on a named version of an official figure, read from fixtures/ (`pnpm
 * fetch:evidence`).
 */
import { billions, millions, percent, trillions } from "@first-print/core";
import kalshiTotals from "../../../fixtures/markets/kalshi-totals.json";
import revisionRules from "../../../fixtures/markets/revision-rules.json";
import stellarDemand from "../../../fixtures/markets/stellar-demand.json";
import tips from "../../../fixtures/rules/us-tips.json";

export const BONDS = trillions(tips.outstanding.usd_millions);

const gdp = Number(kalshiTotals.gdp.advance_estimate.volume_contracts);
const jobs = Number(kalshiTotals.payrolls.own_report.volume_contracts);
/**
 * Contracts on Kalshi markets whose rule names one version: BEA's advance estimate of GDP, or the
 * month's own jobs report.
 */
export const KALSHI_CONTRACTS = { gdp: millions(gdp), both: millions(gdp + jobs) };

const { contracts, leave_out, read, terms_url } = revisionRules.kalshi;
/**
 * Everything traded on Kalshi under terms that leave out later revisions, and the sentence that
 * most of those share.
 */
export const KALSHI_TERMS = {
  share: percent(leave_out.contracts, contracts),
  contracts: billions(leave_out.contracts),
  sentence: read.sentence,
  /** The terms with the most trading behind them. */
  largest: `${terms_url}${read.with_it[0]![0]}.pdf`,
};

const { events, rules } = revisionRules.polymarket;
const total = (what: "events" | "volume_usd") => rules.reduce((sum, r) => sum + r[what], 0);
/**
 * Polymarket's largest events of the past year, and those of them whose rules say if a later
 * correction counts. Dollars, by its own count.
 */
export const POLYMARKET = {
  events,
  named: total("events"),
  volume: `$${billions(total("volume_usd"))}`,
  /** The one with the most trading, and its sentence. */
  largest: rules.map((r) => r.example).reduce((a, b) => (b.volume_usd > a.volume_usd ? b : a)),
};

const { us, other } = stellarDemand.debt;
/**
 * Government debt, of the US and of others, that had tokens on Stellar when that quarter closed.
 */
export const STELLAR_DEBT = `$${billions((us.usd_millions + other.usd_millions) * 1e6)}`;
