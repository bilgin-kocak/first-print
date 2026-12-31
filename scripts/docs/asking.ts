/** What the live oracle can be asked, and how to ask it from a terminal. */
import { isVersion, type VintageRecord } from "@first-print/chain";
import { dayPeriod, nextPeriod, periodDay } from "@first-print/core";
import { stormName } from "../storm-fixtures";
import {
  ASKED,
  formatPeriod,
  formatValue,
  isAttestedOnly,
  link,
  seriesMeaning,
  table,
} from "./format";
import type { Inputs } from "./inputs";

/** Where the figures of the series without a government hash come from. */
const ATTESTED_SOURCES: Record<string, string> = {
  US_PAYEMS_CHG: "BLS figures from the St. Louis Fed's archive",
  NHC_LANDFALL_MB: "The hurricane center's bulletin and final report",
  HOU_HIGH_TEMP_F: "The weather service's reports",
  NYC_HIGH_TEMP_F: "The weather service's reports",
  PAR_HIGH_TEMP_C: "The airport's reports and France's climate record",
};

/** The quarter, the month or the day after this one. */
const following = (period: number) =>
  period > 9_999_999 ? dayPeriod(periodDay(period)! + 86_400_000) : nextPeriod(period);

/** "Q4 2025 to Q3 2026", or "Jun 2025, Dec 2026" when periods are missing in between. */
function periodList(ascending: readonly number[]): string {
  const runs: number[][] = [];
  for (const p of ascending) {
    const run = runs.at(-1);
    if (run && following(run.at(-1)!) === p) run.push(p);
    else runs.push([p]);
  }
  return runs
    .map((run) => [...new Set([run[0]!, run.at(-1)!])].map(formatPeriod).join(" to "))
    .join(", ");
}

/**
 * The series and versions of the live oracle, those with a government hash first. The weather has a
 * deployment file of its own, on the same oracle.
 */
function onRecord({ live, days }: Inputs) {
  const series = [...(live?.series ?? []), ...(days?.series ?? [])];
  return {
    series: series.toSorted((a, b) => +isAttestedOnly(a.id) - +isAttestedOnly(b.id)),
    vintages: [...(live?.vintages ?? []), ...(days?.vintages ?? [])],
  };
}

/** Every series: how to write a period, how to read an answer, and what is on record. */
export function seriesBlock(i: Inputs): string {
  const { series, vintages } = onRecord(i);
  if (series.length === 0) return "No live oracle yet.";
  const rows = series.map((s) => {
    const records = vintages.filter((v) => v.series === s.id);
    const periods = [...new Set(records.map((v) => v.period))].sort((a, b) => a - b);
    const last = periods.at(-1);
    const [example] = records
      .filter((v) => v.period === last)
      .sort((a, b) => s.labels.indexOf(a.label) - s.labels.indexOf(b.label));
    if (last === undefined || !example)
      throw new Error(`the live oracle holds no figure of ${s.id}`);
    const hurricane = (period: number) => {
      const storm = i.storms.find((x) => x.series === s.id && x.period === period);
      return storm && stormName(storm);
    };
    const named = hurricane(last);
    const held = named ? periods.map(hurricane).join(", ") : periodList(periods);
    return [
      `\`${s.id}\``,
      `${seriesMeaning(s.id)}. \`${example.value}\` is ${formatValue(s.id, example.value)}`,
      `\`${last}\` is ${formatPeriod(last)}${named ? `, ${named}` : ""}`,
      s.labels.map((l) => `\`${l}\``).join(", "),
      held,
      isAttestedOnly(s.id)
        ? `${ATTESTED_SOURCES[s.id] ?? "Documents without a hash"}. **Attested-only**`
        : "BEA's report, whose hash Commerce posted",
    ];
  });
  return [
    table(
      [
        "Series",
        "What it is, and how to read a value",
        "Period",
        "Estimates, in order",
        "On record",
        "Behind each figure",
      ],
      rows,
    ),
    `That is **${vintages.length} versions**. Any other period answers \`Pending\`.`,
  ].join("\n\n");
}

/** A Stellar CLI call that only reads. `--send=no` simulates it, so it needs no key. */
const simulate = (source: string, id: string, call: string) =>
  [
    "```bash",
    "stellar contract invoke --network testnet --send=no \\",
    `  --id ${id} \\`,
    `  --source-account ${source} \\`,
    `  -- ${call}`,
    "```",
  ].join("\n");

/** The live record of an estimate that the README opens with. */
function asked(i: Inputs, label: string): VintageRecord {
  // The last record of a label is the one that counts: a voided version is proposed again.
  const v = i.live?.vintages.findLast(isVersion({ ...ASKED, label }));
  if (!v) throw new Error(`the live oracle doesn't hold ${label} of ${ASKED.period}`);
  return v;
}

/** One question to the live oracle, and the answers in the form that the Stellar CLI prints. */
export function askBlock(i: Inputs): string {
  const oracle = i.live?.contracts?.oracle?.id;
  if (!i.live || !oracle) return "No live oracle yet.";
  const reply = (v: VintageRecord) =>
    `\`{"Ready":["${v.value}","${v.label}",${v.released_at}]}\` (${formatValue(v.series, v.value)})`;
  const { series, vintages } = onRecord(i);
  const witness = i.live.contracts?.witness?.id;
  if (!witness) throw new Error("the live oracle has no witness");
  return [
    simulate(
      i.live.accounts.admin!,
      oracle,
      `resolve --series ${ASKED.series} --period ${ASKED.period} --policy '"FirstPrint"'`,
    ),
    `It answers ${reply(asked(i, "ADV"))}. With \`--policy '{"Label":"SECOND"}'\` the same question answers ${reply(asked(i, "SECOND"))}.`,
    `Its [witness](#a-contract-that-doesnt-take-our-word) takes the same call at \`${witness}\`, and answers with the figures that GitHub has confirmed.`,
    `The live oracle holds **${vintages.length} versions** of ${series.length} series. US growth and inflation have the government's hash behind them. Jobs figures, hurricane pressures and three cities' daily highs are attested-only. ${link("Their names, periods and versions", "docs/DEPLOYMENTS.md#what-the-live-oracle-can-be-asked")}.`,
  ].join("\n\n");
}

/** The same question to the live price feed, the way a contract that reads prices asks it. */
export function askFeedBlock(i: Inputs): string {
  const feed = i.live?.contracts?.feed?.id;
  if (!i.live || !feed) return "No live feed yet.";
  const second = asked(i, "SECOND");
  return [
    simulate(
      i.live.accounts.admin!,
      feed,
      `lastprice --asset '{"Other":"${ASKED.period}_SECOND"}'`,
    ),
    `The \`price\` it answers is \`${BigInt(second.value) * 10n ** 13n}\`: ${formatValue(second.series, second.value)}, in 14 decimals.`,
  ].join("\n\n");
}
