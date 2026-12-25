import kalshiTotals from "../../../fixtures/markets/kalshi-totals.json";
import polymarketTotals from "../../../fixtures/markets/polymarket-totals.json";
import stellarDemand from "../../../fixtures/markets/stellar-demand.json";
import tips from "../../../fixtures/rules/us-tips.json";

/** What already depends on a named version of an official figure, read from fixtures/ (`pnpm fetch:evidence`). */
export const BONDS = `$${(Number(tips.outstanding.usd_millions) / 1e6).toFixed(2)} trillion`;

const gdp = Number(kalshiTotals.gdp.advance_estimate.volume_contracts);
const jobs = Number(kalshiTotals.payrolls.own_report.volume_contracts);
export const millions = (n: number) => `${(n / 1e6).toFixed(1)} million`;
/** Contracts on Kalshi markets whose rule names one version: BEA's advance estimate of GDP, or the month's own jobs report. */
export const KALSHI_CONTRACTS = { gdp: millions(gdp), jobs: millions(jobs), both: millions(gdp + jobs) };
/** Polymarket events on US growth whose rule names BEA's advance estimate and rules out later revisions. Dollars, by its own count. */
export const POLYMARKET = { events: polymarketTotals.us_gdp.events, volume: "$" + millions(Number(polymarketTotals.us_gdp.volume_usd)) };
/** Government debt, of the US and of others, that had tokens on Stellar when that quarter closed. */
export const STELLAR_DEBT = `$${((stellarDemand.debt.us.usd_millions + stellarDemand.debt.other.usd_millions) / 1000).toFixed(1)} billion`;
