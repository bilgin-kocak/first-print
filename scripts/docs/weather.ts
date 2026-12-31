/** The markets on New York's next days, with what the days before paid (docs/DEPLOYMENTS.md). */
import { type Deployment, type MarketRecord, isVersion, settledOutcome } from "@first-print/chain";
import { SERIES } from "@first-print/core";
import { formatPeriod, formatValue, table, unixUtc, writeTx } from "./format";
import type { Inputs } from "./inputs";

const NEW_YORK = SERIES.NYC_HIGH_TEMP_F.id;
/** The table has this many days, the newest first. The ones after it have all of them. */
const DAYS = 7;

/** A report's figure and what the market on it paid. */
function told(d: Deployment, period: number, label: string, m: MarketRecord | undefined): string {
  const is = isVersion({ series: NEW_YORK, period, label });
  const v = d.vintages.find((x) => is(x) && !x.voided_tx);
  const figure = v && writeTx(d, v.propose_tx, formatValue(NEW_YORK, v.value));
  const outcome = m && settledOutcome(m);
  const paid = outcome && `**${outcome}** in ${writeTx(d, m.settle?.tx)}`;
  // Without a report in time the market refunds everyone, and nothing records it later.
  const missing = outcome === "VOID" ? "none in time" : "not recorded yet";
  return [figure ?? missing, paid].filter(Boolean).join(", ");
}

/** The markets on New York's next days, and the days before with their reports. */
export function daysBlock(i: Inputs): string {
  const d = i.days;
  if (!d) return "No weather markets yet.";
  const here = <T extends { series: string }>(records: readonly T[]) =>
    records.filter((r) => r.series === NEW_YORK);
  const periods = [...here(d.vintages), ...here(d.markets)].map((r) => r.period);
  const newest = [...new Set(periods)].sort((a, b) => b - a).slice(0, DAYS);
  const rows = newest.map((period) => {
    const markets = here(d.markets).filter((m) => m.period === period);
    const on = (policy: string) => markets.find((m) => m.policy === policy);
    const [m] = markets;
    return [
      formatPeriod(period),
      m ? `Warmer than ${formatValue(NEW_YORK, m.threshold)}?` : "no market",
      m ? unixUtc(m.betting_closes_at) : "—",
      told(d, period, "EVENING", on("FirstPrint")),
      told(d, period, "MORNING", on("Label(MORNING)")),
    ];
  });
  return [
    table(
      ["New York's day", "Question", "Betting closes", "Evening report", "Morning report"],
      rows,
    ),
    `An hourly job records the reports, settles the days that are over and opens the next ones until ${i.season.last}. A day without a readable report refunds everyone.`,
  ].join("\n\n");
}
