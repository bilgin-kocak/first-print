import kalshiTotals from "../../../fixtures/markets/kalshi-totals.json";
import tips from "../../../fixtures/rules/us-tips.json";

/** What already depends on a named version of an official figure, read from fixtures/ (`pnpm fetch:evidence`). */
export const BONDS = `$${(Number(tips.outstanding.usd_millions) / 1e6).toFixed(2)} trillion`;
/** Kalshi's contracts on GDP markets whose rule names the advance estimate. */
export const KALSHI_CONTRACTS = `${(Number(kalshiTotals.gdp.advance_estimate.volume_contracts) / 1e6).toFixed(1)} million`;
