/**
 * The generated parts of README.md: the problem and the cases (docs/overview.ts), then what is
 * deployed, what has settled on it, and how to ask it. The longer tables are in the documents next
 * to this file, in docs/.
 */
import { isVersion, type Deployment, type VintageRecord } from "@first-print/chain";
import { SERIES, dayPeriod, nextPeriod, periodDay } from "@first-print/core";
import { HEDGE_OUTCOMES, aidParts, coverOutcome, feedFigure, snippet } from "./docs/examples";
import {
  isAttestedOnly,
  DEMO_PATH,
  LIVE_PATH,
  answer,
  contract,
  formatPeriod,
  formatValue,
  isoUtc,
  link,
  outcome,
  policy,
  seriesMeaning,
  table,
  unixUtc,
  writeTx,
  xlm,
} from "./docs/format";
import type { Inputs } from "./docs/inputs";
import {
  ASKED,
  casesBlock,
  couponsBlock,
  oftenBlock,
  policiesBlock,
  problemBlock,
  stellarBlock,
} from "./docs/overview";
import { bettorsBlock, daysBlock } from "./docs/weather";
import { stormName } from "./storm-fixtures";

const HEDGE = "docs/EXAMPLES.md#a-market-built-for-token-prices";

/** Where the figures of the series without a government hash come from. */
const ATTESTED_SOURCES: Record<string, string> = {
  US_PAYEMS_CHG: "BLS figures from the St. Louis Fed's archive",
  NHC_LANDFALL_MB: "The hurricane center's bulletin and final report",
  HOU_HIGH_TEMP_F: "The weather service's reports",
  NYC_HIGH_TEMP_F: "The weather service's reports",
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
 * What a contract can ask the live oracle: every series, how to write a period and read an answer,
 * and what is on record.
 */
export function seriesBlock(i: Inputs): string {
  if (!i.live?.series) return "No live oracle yet.";
  // The weather has a file of its own, on the same oracle.
  const d = {
    series: [...i.live.series, ...(i.days?.series ?? [])],
    vintages: [...i.live.vintages, ...(i.days?.vintages ?? [])],
  };
  const attested = (series: string) =>
    d.vintages.some((v) => v.series === series && v.tier === "AttestedOnly");
  // The ones with a government hash first.
  const listed = d.series.toSorted((a, b) => Number(attested(a.id)) - Number(attested(b.id)));
  const rows = listed.map((s) => {
    const records = d.vintages.filter((v) => v.series === s.id);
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
      attested(s.id)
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
    `That is **${d.vintages.length} versions**. Any other period answers \`Pending\`.`,
  ].join("\n\n");
}

/** The contracts on testnet. */
export function contractsBlock(i: Inputs): string {
  const { live, demo } = i;
  if (!live) return `\`${LIVE_PATH}\` doesn't exist yet: the live deployment hasn't run.`;
  const row = (
    d: Deployment | undefined,
    key: "oracle" | "market" | "feed" | "swap" | "cover" | "aid",
    name: string,
  ) => {
    const c = d?.contracts?.[key];
    return d && c ? [[name, contract(d, c.id), writeTx(d, c.deploy_tx)]] : [];
  };
  return table(
    ["Contract on testnet", "ID", "Deployed in"],
    [
      ...row(live, "oracle", "**Live oracle**"),
      ...row(live, "aid", "**Live storm aid**"),
      ...row(live, "market", "**Live market**"),
      ...row(live, "feed", "**Live price feed** (SEP-40)"),
      ...row(live, "cover", "**Live revision cover**"),
      ...row(demo, "oracle", "Oracle of the last `pnpm demo` run"),
      ...row(demo, "aid", "Its storm aid"),
      ...row(demo, "market", "Its market"),
      ...row(demo, "feed", "Its price feed"),
      ...row(demo, "swap", "Its swap on a revision"),
      ...row(demo, "cover", "Its revision cover"),
    ],
  );
}

/** Everything that settled on the oracle in the last demo run, with the transaction of each. */
export function settledBlock(i: Inputs): string {
  const d = i.demo;
  if (!d) return `\`${DEMO_PATH}\` doesn't exist yet: run \`pnpm demo\`.`;
  const rows: string[][] = [];
  const add = (what: string, version: string, came: string, tx: string | undefined) =>
    rows.push([what, version, came, writeTx(d, tx)]);
  const on = (series: string, a: { label: string; value: string }) =>
    `${a.label} ${formatValue(series, a.value)}`;
  for (const p of aidParts(i, d))
    add(
      `Aid after ${p.storm}, part ${p.part} (attested-only figures)`,
      p.versions,
      `${p.came} on ${p.figures}`,
      p.tx,
    );
  for (const m of d.markets.filter((x) => x.settle)) {
    // The run itself says why a market refunded everyone.
    const said = d.demo_steps?.find((s) => s.tx === m.settle!.tx)?.outcome.replace(/^VOID: /, "");
    add(
      `Market: ${m.question}`,
      `\`${policy(m.policy)}\``,
      outcome(m) === "VOID"
        ? `**VOID**, everyone refunded${said ? `: ${said}` : ""}`
        : `**${outcome(m)}** on ${answer(m)}`,
      m.settle!.tx,
    );
  }
  for (const n of d.notes ?? []) {
    if (n.pay)
      add(
        `GDP-linked note on ${xlm(n.principal)} XLM`,
        `\`${policy(n.policy)}\``,
        `**${xlm(n.pay.amount)} XLM** on ${on(n.series, n.pay.answer)}`,
        n.pay.tx,
      );
  }
  for (const s of d.swaps ?? []) {
    if (s.settle)
      add(
        "Swap on the revision between the two notes",
        `\`${policy(s.from)}\`, \`${policy(s.to)}\``,
        `**${xlm(s.settle.amount)} XLM** on ${on(s.series, s.settle.from)} and ${on(s.series, s.settle.to)}`,
        s.settle.tx,
      );
  }
  for (const c of d.covers ?? []) {
    if (c.settle)
      add(
        `Cover on the answer to: ${c.question}${isAttestedOnly(c.series) ? " (attested-only figures)" : ""}`,
        [c.paid_on, ...c.later].map((p) => `\`${policy(p)}\``).join(", "),
        coverOutcome(c),
        c.settle.tx,
      );
  }
  for (const m of d.hedge?.markets ?? []) {
    if (m.resolve)
      add(
        `Our copy of [Stellar Hedge](${HEDGE}), another author's market, its code unchanged`,
        `\`${m.asset}\``,
        `${HEDGE_OUTCOMES[m.resolve.status] ?? m.resolve.status} on ${feedFigure(m.resolve.price)}`,
        m.resolve.tx,
      );
  }
  return [
    table(
      ["Settled in the last `pnpm demo` run", "On which version", "Outcome", "Transaction"],
      rows,
    ),
    `That run was on ${isoUtc(d.created_at)}, with ${d.txs.length} transactions.`,
  ].join("\n\n");
}

/**
 * What the last demo run tried and the contracts refused, each a failed transaction on the ledger.
 */
export function refusedBlock(i: Inputs): string {
  const d = i.demo;
  if (!d) return `\`${DEMO_PATH}\` doesn't exist yet: run \`pnpm demo\`.`;
  const why = new Map(d.txs.map((t) => [t.hash, t.refused]));
  const rows = (d.demo_steps ?? []).flatMap((s) => {
    const error = s.tx && why.get(s.tx);
    return error ? [[s.what, `\`${error}\``, writeTx(d, s.tx)]] : [];
  });
  return rows.length
    ? table(["Tried in that run", "The contract's answer", "Failed transaction"], rows)
    : "That run sent no call to be refused.";
}

/** The live markets. Anyone can bet on one until its betting closes. */
export function openBlock(i: Inputs): string {
  const d = i.live;
  if (!d?.markets.length) return "No live markets yet.";
  return table(
    [
      "#",
      "Live market",
      "On which version",
      "Betting closes",
      "Without a figure, refunds from",
      "Outcome",
    ],
    d.markets.map((m) => [
      String(m.id),
      m.question,
      `\`${policy(m.policy)}\``,
      unixUtc(m.betting_closes_at),
      unixUtc(m.resolve_by),
      m.settle
        ? `**${outcome(m)}** in ${m.settle.tx ? writeTx(d, m.settle.tx) : "a transaction that wasn't recorded"}`
        : outcome(m),
    ]),
  );
}

/**
 * One question to the live oracle from a terminal, and the versions it holds in the form the
 * Stellar CLI prints.
 */
export function askBlock(i: Inputs): string {
  const oracle = i.live?.contracts?.oracle?.id;
  // The last record of a label is the one that counts: a voided version is proposed again.
  const [adv, second] = ["ADV", "SECOND"].map((label) =>
    i.live?.vintages.findLast(isVersion({ ...ASKED, label })),
  );
  if (!i.live || !oracle || !adv || !second)
    return "The live oracle doesn't hold both estimates yet.";
  const reply = (v: VintageRecord) =>
    `\`{"Ready":["${v.value}","${v.label}",${v.released_at}]}\` (${formatValue(v.series, v.value)})`;
  const source = i.live.accounts.admin;
  const invoke = (id: string, call: string) =>
    [
      "```bash",
      "stellar contract invoke --network testnet --send=no \\",
      `  --id ${id} \\`,
      `  --source-account ${source} \\`,
      `  -- ${call}`,
      "```",
    ].join("\n");
  const parts = [
    invoke(
      oracle,
      `resolve --series ${ASKED.series} --period ${ASKED.period} --policy '"FirstPrint"'`,
    ),
    `It answers ${reply(adv)}. With \`--policy '{"Label":"SECOND"}'\` the same question answers ${reply(second)}.`,
  ];
  const feed = i.live.contracts?.feed?.id;
  if (feed) {
    parts.push(
      `A contract that already reads SEP-40 prices, as Reflector's feeds give them, needs no new code if you can set its price source (${link("how that was tested", HEDGE)}). Point it at the live price feed and ask for the estimate by name:`,
      invoke(feed, `lastprice --asset '{"Other":"${ASKED.period}_SECOND"}'`),
      `The \`price\` it answers is \`${BigInt(second.value) * 10n ** 13n}\`: ${formatValue(second.series, second.value)}, in 14 decimals.`,
    );
  }
  return parts.join("\n\n");
}

/** The way back from the live oracle's code on testnet to the build GitHub attested. */
export function codeBlock(i: Inputs): string {
  const oracle = i.live?.contracts?.oracle?.id;
  const hash = i.live?.wasm?.oracle?.sha256;
  if (!oracle || !hash) return "No live oracle yet.";
  return [
    [
      "```bash",
      `stellar contract fetch --network testnet --id ${oracle} --out-file oracle.wasm`,
      "```",
    ].join("\n"),
    ["```bash", "gh attestation verify oracle.wasm --repo bilgin-kocak/first-print", "```"].join(
      "\n",
    ),
    `The live oracle's code is \`${hash}\`, and the second command prints \`✓ Verification succeeded!\` for it.`,
  ].join("\n\n");
}

/**
 * What the oracle's two sides cost in network fees: writing a figure down, and settling on it. In
 * XLM, rounded up.
 */
export function feesBlock(i: Inputs): string {
  const most = (operation: string) => {
    const fees =
      i.costs?.transactions
        .filter((t) => t.operation === operation)
        .map((t) => Number(t.fee_charged_stroops)) ?? [];
    if (fees.length === 0) throw new Error(`docs/costs.json has no “${operation}”`);
    return (Math.ceil(Math.max(...fees) / 1e5) / 100).toFixed(2);
  };
  // Growth and inflation, each with its estimates of four quarters.
  const { US_REAL_GDP_SAAR: growth, US_PCE_PRICES_SAAR: prices } = SERIES;
  const records = 4 * (growth.labels.length + prices.labels.length);
  const year = Math.ceil(10 * records * Number(most("propose"))) / 10;
  return `In the last \`pnpm demo\` run, the network charged at most **${most("propose")} XLM** to record a figure and **${most("settle")} XLM** to settle a market on it ([every operation](docs/COSTS.md)). US growth and inflation are ${records} records a year, about ${year} XLM at those fees.`;
}

export const readmeBlocks = (i: Inputs): Record<string, string> => ({
  bettors: bettorsBlock(i),
  problem: problemBlock(i),
  coupons: couponsBlock(i),
  often: oftenBlock(i),
  cases: casesBlock(i),
  stellar: stellarBlock(i),
  policies: policiesBlock(i),
  integration: snippet(i.examples.aid, "examples/aid/src/lib.rs"),
  series: seriesBlock(i),
  ask: askBlock(i),
  fees: feesBlock(i),
  contracts: contractsBlock(i),
  settled: settledBlock(i),
  refused: refusedBlock(i),
  days: daysBlock(i),
  open: openBlock(i),
  code: codeBlock(i),
});
