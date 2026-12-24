import { EXPLORER } from "@first-print/core";
import revision from "../../../fixtures/feeds/ampleforth-bea-revision.json";
import kalshiTotals from "../../../fixtures/markets/kalshi-totals.json";
import polymarketTotals from "../../../fixtures/markets/polymarket-totals.json";
import tips from "../../../fixtures/rules/us-tips.json";

/** What already depends on a named version of an official figure, read from fixtures/ (`pnpm fetch:evidence`). */
export const BONDS = `$${(Number(tips.outstanding.usd_millions) / 1e6).toFixed(2)} trillion`;

/** A fund that tracks those bonds, on Stellar mainnet. */
export const BOND_FUND = EXPLORER.pubnetAsset(tips.on_stellar.asset_code, tips.on_stellar.asset_issuer);

/** Days on which a contract on Ethereum followed a wrong target, one run a day, after BEA revised its price index. */
export const THROWN_OFF_DAYS = revision.wrong.runs;

const gdp = Number(kalshiTotals.gdp.advance_estimate.volume_contracts);
const jobs = Number(kalshiTotals.payrolls.own_report.volume_contracts);
const millions = (contracts: number) => `${(contracts / 1e6).toFixed(1)} million`;
/** Contracts on Kalshi markets whose rule names one version: BEA's advance estimate of GDP, or the month's own jobs report. */
export const KALSHI_CONTRACTS = { gdp: millions(gdp), jobs: millions(jobs), both: millions(gdp + jobs) };
/** Polymarket events on US growth whose rule names BEA's advance estimate and rules out later revisions. Dollars, by its own count. */
export const POLYMARKET = { events: polymarketTotals.us_gdp.events, volume: "$" + millions(Number(polymarketTotals.us_gdp.volume_usd)) };
