/** What already depends on a named version of an official figure, read from fixtures/ (`pnpm fetch:evidence`). */
import { billions, millions, percent, trillions } from "@first-print/core";
import kalshiTotals from "../../../fixtures/markets/kalshi-totals.json";
import polymarketTotals from "../../../fixtures/markets/polymarket-totals.json";
import revisionRules from "../../../fixtures/markets/revision-rules.json";
import stellarDemand from "../../../fixtures/markets/stellar-demand.json";
import tips from "../../../fixtures/rules/us-tips.json";

export const BONDS = trillions(tips.outstanding.usd_millions);

const gdp = Number(kalshiTotals.gdp.advance_estimate.volume_contracts);
const jobs = Number(kalshiTotals.payrolls.own_report.volume_contracts);
/** Contracts on Kalshi markets whose rule names one version: BEA's advance estimate of GDP, or the month's own jobs report. */
export const KALSHI_CONTRACTS = { gdp: millions(gdp), both: millions(gdp + jobs) };

const { contracts, leave_out, read, terms_url } = revisionRules.kalshi;
/** Everything traded on Kalshi under terms that leave out later revisions, and the sentence that most of those share. */
export const KALSHI_TERMS = {
  share: percent(leave_out.contracts, contracts),
  contracts: billions(leave_out.contracts),
  sentence: read.sentence,
  /** The terms with the most trading behind them. */
  largest: `${terms_url}${read.with_it[0]![0]}.pdf`,
};

/** Polymarket events on US growth whose rule names BEA's advance estimate and rules out later revisions. Dollars, by its own count. */
export const POLYMARKET = { events: polymarketTotals.us_gdp.events, volume: `$${millions(Number(polymarketTotals.us_gdp.volume_usd))}` };

const { us, other } = stellarDemand.debt;
/** Government debt, of the US and of others, that had tokens on Stellar when that quarter closed. */
export const STELLAR_DEBT = `$${billions((us.usd_millions + other.usd_millions) * 1e6)}`;
