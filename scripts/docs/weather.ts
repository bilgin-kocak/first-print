/**
 * The README's parts on the weather: who bets on a number that is corrected, and the markets on New
 * York's next days with what the days before paid.
 */
import { type Deployment, type MarketRecord, isVersion, settledOutcome } from "@first-print/chain";
import { SERIES } from "@first-print/core";
import {
  formatPeriod,
  formatValue,
  link,
  millions,
  billions,
  percent,
  table,
  thousands,
  unixUtc,
  writeTx,
} from "./format";
import type { Inputs } from "./inputs";

const SITE = "https://bilgin-kocak.github.io/first-print/#weather";
const STORY = "docs/EVIDENCE.md#bets-on-the-weather";
const NEW_YORK = SERIES.NYC_HIGH_TEMP_F.id;
/** The README lists this many days, the newest first. docs/DEPLOYMENTS.md has all of them. */
const DAYS = 7;

/** The people who meet the problem every day, in numbers, and one day that shows it. */
export function bettorsBlock(i: Inputs): string {
  const { kalshi, polymarket: p, highs: h, corrected } = i.weather;
  const day = corrected.find((d) => d.city === "Houston" && d.period === 20260704);
  if (!day?.kalshi) throw new Error("Houston's Fourth of July isn't in the evidence");
  const count = (n: number) => thousands(String(n));
  return [
    `**People who bet on the weather meet this every day.** From ${p.from} to ${p.to}, **$${millions(p.volume_usd)}** was traded on Polymarket on ${count(p.events)} questions about one day's temperature, and Polymarket pays out on chain. On Kalshi, weather markets have traded ${billions(kalshi.contracts)} contracts. The number they pay on isn't final when it comes out. In ${h.cities.length} US cities, the high in the next morning's report differed from the evening's on **${count(h.changed_by_morning)} of ${count(h.days)} days**, or ${percent(h.changed_by_morning, h.days)}.`,
    `The record can change later still. For ${formatPeriod(day.period)}, Houston's report said ${day.morning}°F, and Kalshi paid “${day.kalshi.paid}”, as its rules say. The record now says ${day.record}°F ([the reports, and every such day](${STORY})).`,
    `On First Print the version is part of the bet. Until ${i.season.last}, two markets open every day on New York's next high, one on the evening's report and one on the next morning's: **[bet on tomorrow's](${SITE})**. The weather service posts no hash of its reports, so these figures are attested-only.`,
  ].join("\n\n");
}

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
    `An hourly job records the reports, settles the days that are over and opens the next ones until ${i.season.last}. A day without a readable report refunds everyone. ${link("Every day so far", "docs/DEPLOYMENTS.md#new-yorks-daily-high-attested-only")}.`,
  ].join("\n\n");
}
