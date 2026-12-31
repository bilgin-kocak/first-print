/**
 * docs/EVIDENCE.md: who already pays on a version of an official figure, and what happened when the
 * version changed.
 */
import { isVersion } from "@first-print/chain";
import {
  EXPLORER,
  GROWTH_MEASURE,
  JOBS_MEASURE,
  buckets,
  formatPeriod,
  formatQuarterPeriod,
} from "@first-print/core";
import type { FeedRound } from "../feed-history";
import type { SeriesAnswers, Tally } from "../revised-answers";
import type { Counts } from "../revision-rules";
import { daysToReport } from "../storm-fixtures";
import { paidAnother } from "../weather-evidence";
import {
  ESTIMATES,
  answer,
  billions,
  fetched,
  isoUtc,
  link,
  mainnetTx,
  millions,
  month,
  outcome,
  percent,
  policy,
  scaled,
  table,
  thousands,
  trillions,
  writeTx,
} from "./format";
import type { Inputs, JudgmentFigure } from "./inputs";

export const of = ({ changed, followed }: SeriesAnswers, what: "reports" | "questions") =>
  `${changed[what]} of ${followed[what]}`;

/**
 * Every question Kalshi has settled on US jobs and growth, against the two estimates that followed
 * the figure it paid on.
 */
export function answersBlock(i: Inputs): string {
  const { jobs, growth, retrieved_at } = i.answers;
  const name = (period: string) => formatPeriod(Number(period.replace(/-Q?/, "")));
  const traded = (t: Tally) => (Number(t.contracts) / 1e6).toFixed(1);
  const row = (what: string, each: string, s: SeriesAnswers) => {
    const counted = s.reports.filter((r) => r.later.length > 0);
    return [
      `${what}, ${name(counted[0]!.period)} to ${name(counted.at(-1)!.period)}`,
      `**${of(s, "reports")}** ${each}`,
      of(s, "questions"),
      `${traded(s.changed)} of ${traded(s.followed)} million`,
    ];
  };
  return [
    table(
      [
        "Kalshi's settled questions on",
        "Where a later estimate changed an answer",
        "Answers that changed",
        "Contracts traded on those",
      ],
      [
        row("Jobs added in a month", "reports", jobs),
        row("Real GDP growth in a quarter", "quarters", growth),
      ],
    ),
    "The closer the first figure was to a question's line, the more often a later one changed the answer:",
    table(
      [
        "Jobs: first figure",
        "Answers that changed",
        "GDP growth: first figure",
        "Answers that changed",
      ],
      buckets(jobs.reports, JOBS_MEASURE).map((j, n) => {
        const g = buckets(growth.reports, GROWTH_MEASURE)[n]!;
        return [j, g].flatMap((b) => [
          b.words,
          `**${Math.round((100 * b.changed) / b.asked)}%**, ${b.changed} of ${b.asked}`,
        ]);
      }),
    ),
    `_${fetched(retrieved_at, ["fixtures/markets/revised-answers.json"])} The file holds every question with what Kalshi paid, and the figures from ALFRED, the St. Louis Fed's archive of past versions. A report counts once a later estimate has followed it._`,
  ].join("\n\n");
}

/**
 * How much is bet on the weather, how often a day's official high changed, and the days on which
 * Kalshi had paid another range than the one the record is in now.
 */
export function weatherBlock(i: Inputs): string {
  const { kalshi: k, polymarket: p, highs: h, corrected, retrieved_at } = i.weather;
  const degrees = (n: number | null) => (n === null ? "" : `${n}°F`);
  const settled = corrected.filter((d) => d.kalshi);
  const another = settled.filter(paidAnother).sort((a, b) => b.period - a.period);
  const count = (n: number) => thousands(String(n));
  return [
    table(
      ["Where", "Markets on the weather", "Traded"],
      [
        ["Kalshi", `${count(k.series)} series, all time`, `${billions(k.contracts)} contracts`],
        [
          "Polymarket, which pays out on chain",
          `${count(p.events)} settled events on a day's temperature, ${p.from} to ${p.to}`,
          `$${millions(p.volume_usd)}`,
        ],
      ],
    ),
    `**${count(p.with_sentence)} of the ${count(p.events)} events on Polymarket have the same sentence on later corrections:**`,
    `> “${p.sentence}”`,
    `The US National Weather Service gives a day's high twice, in the evening and in the full report of the next morning. After that the climate record can still correct it. In ${h.cities.length} US cities that Kalshi has markets on, from ${h.from} to ${h.to}:`,
    table(
      ["Compared", "Days", "Different"],
      [
        [
          "The last report of the evening and the first of the next morning",
          count(h.days),
          `**${count(h.changed_by_morning)}**, ${percent(h.changed_by_morning, h.days)}`,
        ],
        [
          "That report of the morning and the record now",
          count(h.recorded),
          `**${count(h.changed_later)}**, ${percent(h.changed_later, h.recorded)}`,
        ],
      ],
    ),
    `Kalshi had markets on ${settled.length} of those ${corrected.length} corrected days. On ${another.length} of them it had paid another range than the one the record is in now, as its rules say:`,
    table(
      ["Day", "Evening", "Morning", "Record now", "Kalshi paid", "The record is in", "Contracts"],
      another.map((d) => [
        `${d.city}, ${formatPeriod(d.period)}`,
        degrees(d.evening),
        degrees(d.morning),
        `**${degrees(d.record)}**`,
        link(d.kalshi!.paid, d.kalshi!.source_url),
        d.kalshi!.record_is_in,
        thousands(d.kalshi!.contracts),
      ]),
    ),
    `_${fetched(retrieved_at, ["fixtures/markets/weather.json"])} The reports come from [Iowa State University's archive](https://mesonet.agron.iastate.edu/wx/afos/) and the record from the [regional climate centers](https://www.rcc-acis.org/). The file has the counts of each city and every corrected day._`,
  ].join("\n\n");
}

/** The policy that says the same as a rule on Polymarket. */
const SAME_AS: Record<Counts, string> = {
  "what is published first": "`FirstPrint`",
  "what stands when the market's time is up": "`AsOf(t)`, with `t` at the end of that time",
  "what stands when the market is settled": "`AsOf(t)`, with `t` at the settlement",
};

/**
 * What the terms on two prediction markets say about a result that is revised later, and how much
 * is traded under them.
 */
export function termsBlock(i: Inputs): string {
  const { kalshi: k, polymarket: p, retrieved_at } = i.terms;
  const { leave_out, read, missing } = k;
  if (read.without.length > 0 || p.unsorted.length > 0)
    throw new Error("terms that say something else need words of their own here");
  const large = k.categories.filter(([, contracts]) => contracts >= 1e9);
  const total = (of: "events" | "volume_usd") => p.rules.reduce((t, r) => t + r[of], 0);
  const usd = (n: number) => `$${n >= 1e9 ? billions(n) : millions(n)}`;
  return [
    `Kalshi's API lists ${thousands(String(k.series))} series, with ${billions(k.contracts)} contracts traded. We read the terms behind most of that trading, ${leave_out.terms + missing.length} documents. At ${missing.length} of their addresses there is nothing to read. **The other ${leave_out.terms} all leave out later revisions, and ${percent(leave_out.contracts, k.contracts)} of everything traded on Kalshi is under them.** Of these, ${read.with_it.length} use the same sentence:`,
    `> “${read.sentence}”`,
    table(
      [
        "Kalshi's category",
        "Contracts traded",
        "Of those, under terms that leave out later revisions",
      ],
      large.map(([category, contracts, covered]) => [
        category,
        billions(contracts),
        percent(covered, contracts),
      ]),
    ),
    `The rest of each category is under terms we didn't read. The other ${k.categories.length - large.length} categories are smaller. On First Print this sentence is \`AsOf(t)\`, with \`t\` at the contract's end.`,
    `Polymarket's rules choose more than one version. Of its ${p.events} most traded events that ended in the past year, ${total("events")} have a sentence on later corrections, with ${usd(total("volume_usd"))} traded:`,
    table(
      ["What counts", "Events", "Traded", "The sentence in the most traded one", "On First Print"],
      p.rules.map((r) => [
        r.counts.replace(/^w/, "W"),
        String(r.events),
        usd(r.volume_usd),
        `${link(r.example.title, `https://polymarket.com/event/${r.example.slug}`)}: “${r.example.sentence}”`,
        SAME_AS[r.counts],
      ]),
    ),
    `_${fetched(retrieved_at, ["fixtures/markets/revision-rules.json"])} The file names every document with the contracts traded under it. These are the terms published that day, and an older series may have been traded under earlier ones._`,
  ].join("\n\n");
}

/**
 * One error in a price index and what its government did about it: the bonds kept to the first
 * figures, the pensions were made up.
 */
export function correctionBlock(i: Inputs): string {
  const { index, error, bonds, pensions, retrieved_at } = i.correction;
  const { increase, law, payment } = pensions;
  return [
    table(
      ["Paid by the index", "After the correction", "Settled", "On First Print"],
      [
        [
          "Inflation-indexed bonds and savings bonds",
          `**The first figures stayed.** Payments ${part(bonds.quote, "are not adjusted if previously reported CPI figures are revised")}`,
          `On ${link(bonds.date!, bonds.source_url)}, the day the corrected index came out`,
          "`FirstPrint`",
        ],
        [
          "Social Security",
          `**The difference was paid.** The increase for 2000 had been ${increase.paid} and was ${link(`corrected to ${increase.corrected}`, increase.source_url)}`,
          `By ${link("an act of Congress", law.source_url)}, signed on ${law.date}. One-time payments to about ${payment.people} people were ${link("announced", payment.source_url)} on ${payment.date}`,
          "The difference between two versions, like [the swap](docs/EXAMPLES.md#a-swap-on-the-revision)",
        ],
      ],
    ),
    [
      `- **The error.** It was ${part(error.announced.quote, "in the software used to calculate")} the index's rent components, ${part(error.announced.quote, "for the period January 1999 through August 2000")} (${link(`White House budget office, ${error.announced.date}`, error.announced.source_url)}).`,
      `- **How small it was.** The increase rests on the index's average in the third quarter of 1999. One of the three months was off by a tenth of a point: ${index.published} in September instead of ${index.correct} (the same bulletin).`,
      `- **What the law asked for.** Payments that ${part(law.quote, "are targeted to the amount of the shortfall experienced by individual beneficiaries")}.`,
    ].join("\n"),
    `_${fetched(retrieved_at, ["fixtures/cases/us-cpi-error-2000.json"])} Of the release on the payments it has only the headline, because ssa.gov refuses scripts._`,
  ].join("\n\n");
}

const feedLink = (i: Inputs) =>
  link("Chainlink's US GDP feed", `https://etherscan.io/address/${i.feed.proxy}`);

const CANCELLED_QUARTER = 20253;

/** Q3 2025, whose advance estimate BEA cancelled: what each source answered, and when. */
export function cancelledBlock(i: Inputs): string {
  const { kalshi: k, polymarket: p, retrieved_at } = i.cancelled;
  const { above, ...flipped } = k.flipped;
  const says = (figure: string) => (Number(figure) > Number(above) ? "YES" : "NO");
  const first = i.fixtures.find((f) => f.expected.period === CANCELLED_QUARTER);
  const before = i.fixtures.filter((f) => f.expected.period === CANCELLED_QUARTER - 1).at(-1);
  // The feed's first round after the hour the estimate was due.
  const stale = i.feed.rounds.find((r) => Date.parse(r.updated_at) > Date.parse(k.closed_at));
  if (!first?.posting || !first.extraction.released_at || !before || !stale)
    throw new Error("the Q3 2025 case is incomplete");
  if (
    stale.change ||
    stale.answer !== k.settled_on ||
    scaled(before.expected.value, 1) !== k.settled_on
  ) {
    throw new Error(`${k.settled_on}% isn't what BEA had published for the quarter before`);
  }
  const figure = scaled(first.expected.value, 1);
  const rows = [
    [
      `${feedLink(i)}, round ${stale.round}`,
      `updated ${isoUtc(stale.updated_at)}`,
      `${stale.answer}%`,
      says(stale.answer),
    ],
    [
      `Kalshi [\`${flipped.ticker}\`](${flipped.source_url})`,
      `settled ${isoUtc(k.settled_at)}`,
      `${k.settled_on}%`,
      `**${flipped.result.toUpperCase()}**`,
    ],
    [
      `BEA's first figure for the quarter (${mainnetTx(first.posting.tx_hash)}: its hash, on Stellar)`,
      `released ${isoUtc(first.extraction.released_at)}`,
      `**${figure}%**`,
      `**${says(figure)}**`,
    ],
  ];
  const d = i.demo;
  for (const m of d?.markets.filter((x) => x.period === CANCELLED_QUARTER && x.settle) ?? []) {
    const refunded = outcome(m) === "VOID";
    rows.push([
      `The same question on First Print, \`${policy(m.policy)}\``,
      `settled in ${writeTx(d!, m.settle!.tx)}`,
      refunded ? `none: \`${answer(m)}\`` : answer(m),
      refunded ? "**VOID**, every stake refunded" : `**${outcome(m)}**`,
    ]);
  }
  return [
    table([`“More than ${above}%” in Q3 2025?`, "When", "Figure", "Answer"], rows),
    `Kalshi settled all ${k.markets} of its markets on that release at ${k.settled_on}%, ${thousands(k.volume_contracts)} contracts in total. ${link("Polymarket's market", p.page_url)} on the same quarter, with $${thousands(p.volume_usd)} traded, had named the same estimate. It waited, and closed on ${isoUtc(p.closed_at)}, after BEA's first figure.`,
    `_${fetched(retrieved_at, ["fixtures/markets/gdp-q3-2025.json", "fixtures/feeds/chainlink-us-gdp.json"])}_`,
  ].join("\n\n");
}

/**
 * How real programs take a storm's strength: from the final report, from the first figures, or from
 * the first figures with later ones that can only add.
 */
export function payoutsBlock(i: Inputs): string {
  const { bond, quick, farms, aid } = i;
  const [bulletin, report] = i.storms.filter((s) => s.storm === bond.storm);
  if (!bulletin || !report) throw new Error("the bond's storm needs both of its figures");
  const files = [
    "fixtures/cases/mexico-storm-bond-2015.json",
    "fixtures/cases/jamaica-storm-bond-2025.json",
    "fixtures/cases/aid-on-stellar.json",
  ];
  return [
    table(
      ["Who pays by a storm's strength", "Which figure counts", "What happened", "On First Print"],
      [
        [
          `**Mexico's bond** of $${bond.usd_millions} million`,
          "The center's **final report**",
          `The report came ${daysToReport(bulletin, report)} days after Hurricane Patricia, and the bond paid $${bond.usd_millions_paid} million by it. By the first evening's figure it would have paid all of it ([below](docs/EVIDENCE.md#the-bond-that-waited))`,
          "One version: `Label(REPORT)`",
        ],
        [
          `**Jamaica's bond** of $${quick.usd_millions} million`,
          "It paid **before the final report** was out",
          `“${quick.quotes.landfall.quote}” “${quick.quotes.paid.quote}” That is ${quick.days} days after the landfall (${link("World Bank", quick.quotes.paid.source_url)})`,
          "One version: `FirstPrint`",
        ],
        [
          `**US hurricane insurance for farmers**, with $${farms.paid.usd_millions} million paid for the storms of ${farms.paid.year} (${link("USDA", farms.paid.source_url)})`,
          "The **first data, and later data can only add**",
          `“${farms.rule.quote.slice(farms.rule.quote.indexOf("Once counties"))}” (${link(farms.rule.title, farms.rule.source_url)}). In ${month(farms.added.date)} it ${link(`added ${farms.added.counties_as_printed.length} counties`, farms.added.source_url)} for Hurricane ${farms.added.storm} of ${farms.added.storm_year}`,
          "Both versions: the first one that reaches the line pays, and no later one takes it back",
        ],
      ],
    ),
    `**Aid is paid on Stellar already.** “${aid.quotes.start.quote}” “${aid.quotes.paid.quote}” (${link("CALP Network", aid.quotes.paid.source_url)})`,
    `_${fetched(quick.retrieved_at, files)} The insurance rule is in [\`fixtures/rules/us-hurricane-insurance.json\`](fixtures/rules/us-hurricane-insurance.json), read on ${farms.retrieved_at.slice(0, 10)}. None of them uses First Print._`,
  ].join("\n\n");
}

const STORM_DOCUMENTS: Record<string, string> = {
  UPDATE: "The bulletin that evening",
  REPORT: "The center's final report",
};

/**
 * A bond that paid by a hurricane's pressure: the two figures it could have paid on, and the one
 * its terms named.
 */
export function stormBlock(i: Inputs): string {
  const { bond } = i;
  const storms = i.storms.filter((s) => s.storm === bond.storm);
  const owed = (mb: number) =>
    mb <= bond.all_up_to_mb
      ? bond.usd_millions
      : mb <= bond.half_up_to_mb
        ? bond.usd_millions / 2
        : 0;
  const last = storms.at(-1);
  if (!last || owed(Number(last.value)) !== bond.usd_millions_paid)
    throw new Error("the bond didn't pay by the center's last figure");
  const onChain = (s: Inputs["storms"][number]) => {
    const v = i.live?.vintages.findLast(isVersion(s));
    return i.live && v ? `\`${s.label}\` in ${writeTx(i.live, v.propose_tx)}` : "—";
  };
  const { all, half, version, fallback } = bond.terms;
  return [
    table(
      [
        "Document",
        "Date",
        "Pressure at landfall",
        "What the bond would pay Mexico by it",
        "On the live oracle, attested-only",
      ],
      storms.map((s) => [
        link(STORM_DOCUMENTS[s.label] ?? s.label, s.url),
        s.first_dated ?? s.released_at.slice(0, 10),
        `**${s.value} mb**`,
        `$${owed(Number(s.value))} million${s === last ? ", and **it did**" : ""}`,
        onChain(s),
      ]),
    ),
    [
      `- **The steps.** “${all.quote}” “${half.quote}” (${link(`Artemis, ${half.date}`, half.source_url)})`,
      `- **The version.** “${version.quote}” (the same article)`,
      `- **If the report had come too late.** “${fallback.quote}” (${link(`Artemis, ${fallback.date}`, fallback.source_url)})`,
      `- **The payment.** “${bond.paid.confirmed.quote}” (${link("World Bank", bond.paid.confirmed.source_url)})`,
    ].join("\n"),
    `_${fetched(bond.retrieved_at, ["fixtures/cases/mexico-storm-bond-2015.json"])} The center's documents are in [\`fixtures/storms\`](fixtures/storms)._`,
  ].join("\n\n");
}

/** From this difference on, a storm gets a row of its own. */
const NOTABLE_MB = 3;

/**
 * How often the final report gives another pressure at landfall than the first bulletin, for every
 * major hurricane that came ashore.
 */
export function landfallsBlock(i: Inputs): string {
  const { storms, left_out, totals, retrieved_at } = i.landfalls;
  const change = (s: (typeof storms)[number]) => s.final.mb - s.first.mb;
  const size = (s: (typeof storms)[number]) => Math.abs(change(s));
  const years = storms.map((s) => s.landfall.at.slice(0, 4));
  const notable = storms.filter((s) => size(s) >= NOTABLE_MB).sort((a, b) => size(b) - size(a));
  return [
    `**${totals.differ} of ${totals.compared}** major hurricanes that came ashore from ${years[0]} to ${years.at(-1)} have another pressure at landfall in the final report than in the first bulletin. For ${totals.higher} the final figure is higher, so the storm was weaker than first said, and for ${totals.lower} it is lower. Half of the ${totals.compared} differ by ${totals.median_mb} mb or less. These ${notable.length} differ by ${NOTABLE_MB} mb or more:`,
    table(
      ["Hurricane", "Came ashore", "First bulletin", "Final report", "Difference"],
      notable.map((s) => [
        `${s.name}, ${s.landfall.place}`,
        s.landfall.at.slice(0, 10),
        link(`${s.first.mb} mb`, s.first.source_url),
        link(`${s.final.mb} mb`, s.final.source_url),
        `**${change(s) > 0 ? "+" : "−"}${size(s)} mb**`,
      ]),
    ),
    `_${fetched(retrieved_at, ["fixtures/cases/landfalls.json"])} It has every storm, the line quoted from each document, and the reason why ${left_out.length} more were left out (${left_out.map((s) => s.name).join(", ")}). A bulletin can come out up to half an hour before or after the landfall, so a part of a difference can be real change._`,
  ].join("\n\n");
}

/**
 * The live contract that BEA's new base year threw off: what it divided, the target it got, and
 * what that led to.
 */
export function revisionBlock(i: Inputs): string {
  const {
    base,
    needless,
    policy: contract,
    proposal,
    runs,
    wrong,
    bea,
    source,
    retrieved_at,
  } = i.revision;
  const run = (text: string, tx: string) => `[${text}](https://etherscan.io/tx/${tx})`;
  const date = (at: string) => at.slice(0, 10);
  const target = (figure: string) => `$${Number(figure).toFixed(3)}`;
  const first = runs.find((r) => r.at === wrong.from);
  const before = runs[runs.findIndex((r) => r === first) - 1];
  const after = runs.find((r) => !r.index);
  if (!first || !before || !after)
    throw new Error("the runs don't show the days around BEA's change");
  return [
    table(
      ["Daily runs", "BEA's index ÷ July 2019", "Dollar target", "Scale"],
      [
        [
          `until ${run(date(before.at), before.tx)}`,
          `${wrong.index_before} ÷ ${base.before}`,
          target(before.target),
          "both 2012",
        ],
        [
          `**${wrong.runs} runs** from ${run(date(first.at), first.tx)}`,
          `${wrong.index} ÷ ${base.before}`,
          `**${target(wrong.target)}**`,
          "**2017 over 2012**",
        ],
        [
          `from ${run(date(after.at), after.tx)}`,
          `${wrong.index} ÷ ${base.after}`,
          target(after.target),
          "both 2017",
        ],
      ],
    ),
    `In ${needless.runs} of the ${wrong.runs} runs the price was already within ${needless.percent}% of the right target, and the contract still added ${thousands(needless.ampl)} AMPL to holders' balances. It took a token vote, ${run(`proposal ${proposal.id}`, proposal.created_tx)}, and ${run("a new version of the contract", proposal.executed_tx)}.`,
    `_${fetched(retrieved_at, ["fixtures/feeds/ampleforth-bea-revision.json"])} The runs are event logs of [its contract](https://etherscan.io/address/${contract}), read from ${source}. BEA on the base year: [“${bea.quote}”](${bea.url})_`,
  ].join("\n\n");
}

export function courtBlock(i: Inputs): string {
  const { figures: f, judgments, retrieved_at } = i.court;
  const [trial, appeal] = judgments;
  if (!trial || !appeal) throw new Error("the court case needs both judgments");
  const file = "fixtures/cases/argentina-gdp-2013.json";
  const cite = (x: JudgmentFigure) => `[${x.value}](${x.url})`;
  return [
    table(
      ["Reading of the clause", "2013 growth had to beat", "Official 2013 growth", "Owed for 2013"],
      [
        ["Argentina: adjust the target once", cite(f.target_argentina), cite(f.growth), "nothing"],
        [
          "The courts: adjust it for every year",
          cite(f.target_courts),
          cite(f.growth),
          `about ${cite(f.payment)}, plus interest`,
        ],
      ],
    ),
    `Palladian Partners v Argentina, [${trial.citation}](${trial.url}), upheld on appeal in [${appeal.citation}](${appeal.url}). The official ${f.growth.value} was itself revised to ${cite(f.growth_revised)} in 2016. Each figure links to its paragraph, and [\`${file}\`](${file}) quotes the sentences, read on ${isoUtc(retrieved_at)}.`,
  ].join("\n\n");
}

/** Part of a stored sentence, in quotes. Throws if the sentence doesn't have those words. */
export function part(sentence: string, words: string): string {
  if (!sentence.includes(words)) throw new Error(`the stored sentence doesn't say “${words}”`);
  return `“${words}”`;
}

/**
 * Rules that money already follows, in their own words, and the policy that says the same on First
 * Print.
 */
export function rulesBlock(i: Inputs): string {
  const { guide } = i;
  const { kalshi: k, polymarket: p } = i.markets;
  const { advance_estimate: advance } = i.totals.gdp;
  const { own_report: jobs } = i.totals.payrolls;
  const june = i.jobs.growth;
  const onChain = i.onChain.us_gdp;
  const { regulation: r, outstanding, on_stellar: fund, retrieved_at } = i.treasury;
  const { list, both, missing_month } = i.indices;
  const euro = both.find((x) => x.non_revised.code === "EUR-EXT-CPI");
  if (!euro) throw new Error("the list has no revised and non-revised euro area index");
  const index = (x: { name: string }) => `“${x.name.replace(/^European Union: /, "")}”`;
  return [
    table(
      ["Who follows it", "The rule, in their words", "On First Print"],
      [
        [
          `Contracts that follow the US producer price index: agreements ${part(guide.size, "with a lifetime worth in the trillions of dollars")}, by the [estimate](${guide.source_url}) of the agency that publishes it, the Bureau of Labor Statistics (BLS)`,
          `BLS tells their writers to use ${part(guide.as_of, "the latest version of the PPI data published as of the date specified")}. “${guide.version}”`,
          "`AsOf(t)` with a date. Without one, `FirstPrint` or a later `Label`",
        ],
        [
          `US Treasury, on ${trillions(outstanding.usd_millions)} of inflation-protected bonds ([31 CFR 356](${r.source_url})). A fund that tracks them is already a token on Stellar mainnet: ${link(fund.name, EXPLORER.pubnetAsset(fund.asset_code, fund.asset_issuer))}, with ${fund.accounts} approved accounts ([its issuer's file](${fund.toml_url}))`,
          `“${r.revised}”`,
          "`FirstPrint`",
        ],
        [
          "The same bonds, when a figure is missing",
          `“${r.missing}” “${r.kept}”`,
          "A fallback fixed at issue, like `fallback_at` in [the note](docs/EXAMPLES.md#a-gdp-linked-note)",
        ],
        [
          `Inflation swaps: ${list.name_a_version} of the ${list.indices} index names in [FpML's list](${list.source_url}) say which figure they follow`,
          `${index(euro.non_revised)} is one index, ${index(euro.revised)} is another`,
          "`FirstPrint` for one, a later estimate for the other",
        ],
        [
          `Kalshi, on ${advance.markets} US GDP markets with ${thousands(advance.volume_contracts)} contracts, such as [\`${k.ticker}\`](${k.source_url})`,
          `“${k.rule}”`,
          "`Label(ADV)`",
        ],
        [
          `Kalshi, on ${jobs.markets} US jobs markets with ${thousands(jobs.volume_contracts)} contracts, such as [\`${june.ticker}\`](${june.source_url})`,
          `“${june.rule}”`,
          "`FirstPrint`",
        ],
        [
          `Polymarket, on ${onChain.events} events on US growth with $${thousands(onChain.volume_usd)} traded, such as [Q3 2026](${p.page_url}). They pay out on chain, and every rule leaves out later revisions`,
          `“${p.fallback_rule}”`,
          "`FirstPrint`",
        ],
      ],
    ),
    `BLS never published a consumer price index for October 2025. ISDA [wrote](${missing_month.source_url}) about the swaps that needed one: “${missing_month.quote}”`,
    `_${fetched(retrieved_at, ["fixtures/rules/us-tips.json", "fixtures/rules/inflation-swaps.json", "fixtures/markets/kalshi-totals.json", "fixtures/markets/polymarket-totals.json", "fixtures/markets/gdp-q3-2026.json", "fixtures/markets/jobs-june-2025.json"])} BLS's sentences are in [\`fixtures/rules/bls-price-adjustment.json\`](fixtures/rules/bls-price-adjustment.json), read on ${guide.retrieved_at.slice(0, 10)} in a web reader, because bls.gov refuses scripts. None of them use First Print._`,
  ].join("\n\n");
}

/**
 * How often a feed's answer changed: for a new quarter, and for a quarter it had already answered.
 */
function feedChanges(rounds: readonly FeedRound[]): { quarters: number; revisions: number } {
  const count = (change: FeedRound["change"]) => rounds.filter((r) => r.change === change).length;
  return { quarters: count("new quarter"), revisions: count("revision") };
}

/** What a feed of the latest value did with the README's two estimates. */
export function feedBlock(i: Inputs): string {
  const { rounds, read_at_block, retrieved_at } = i.feed;
  const { quarters, revisions } = feedChanges(rounds);
  const q3 = rounds.filter((r) => r.period === 20263);
  if (q3.length < 2) throw new Error("the feed has no two answers for Q3 2026");
  return [
    `${feedLink(i)} on Ethereum has changed its answer **${quarters + revisions} times** since ${rounds[0]!.updated_at.slice(0, 10)}. ${quarters} times BEA had published a new quarter. **${revisions} times it had revised a quarter the feed had already answered**, as in November:`,
    table(
      ["Round", "Answer", "Updated", "“More than 4.0%?”", "What it was (not in the feed)"],
      q3.map((r) => [
        String(r.round),
        `${r.answer}%`,
        isoUtc(r.updated_at),
        `**${Number(r.answer) > 4 ? "YES" : "NO"}**`,
        `${formatQuarterPeriod(r.period!)}, ${(ESTIMATES[r.label!] ?? r.label!).toLowerCase()} estimate`,
      ]),
    ),
    `_${fetched(retrieved_at, ["fixtures/feeds/chainlink-us-gdp.json"])} Every round was read at Ethereum block ${read_at_block} and matched to BEA's documents by figure and time._`,
  ].join("\n\n");
}

/** The prediction markets that people publish for Stellar, and the feeds Chainlink gives them. */
export function buildersBlock(i: Inputs): string {
  const { builders, relief, feeds, retrieved_at } = i.demand;
  const file = "fixtures/markets/stellar-demand.json";
  const searches = ({ source_urls }: typeof builders) =>
    source_urls.map((url) => link(`“${new URL(url).searchParams.get("q")}”`, url));
  const kinds = [...new Set(feeds.listed.map((f) => f.kind))];
  const { launch } = feeds;
  return [
    `GitHub has ${builders.repositories.length} public repositories that say they are a prediction market on Stellar or a part of one. They belong to **${builders.accounts} accounts**, if accounts with the same project count as one. **${builders.active.accounts} of these** have changed theirs since the start of ${month(builders.active.since)}. We searched for ${searches(builders).join(" and ")} and left out forks and what turned out to be something else. We didn't check which of them run. ${link("The list", file)} is in the repo.`,
    `Counted the same way, **${relief.accounts} accounts** have a repository for crop or weather insurance or for disaster aid on Stellar, ${relief.repositories.length} repositories in all, and ${relief.active.accounts} of the accounts have changed theirs since the start of ${month(relief.active.since)} (searches: ${searches(relief).join(", ")}). Whoever pays by rain, wind or the strength of a storm has to say which report counts.`,
    `Chainlink's feeds are live on Stellar too. The Stellar Development Foundation ${link("wrote", launch.source_url)} on ${launch.date} that with them ${part(launch.quote, "developers have access to the market data needed to launch secure lending markets, prediction markets, perpetual futures, and other innovative onchain financial applications")}. ${link("Its guide", feeds.source_url)} says what the feeds cover: ${part(feeds.quote, "nine assets at the time of writing, all priced against USD")}.`,
    table(
      ["What Chainlink prices on Stellar", "Feeds"],
      kinds.map((kind) => [
        kind,
        feeds.listed
          .filter((f) => f.kind === kind)
          .map((f) => f.feed)
          .join(", "),
      ]),
    ),
    `_${fetched(retrieved_at, [file])} As far as we know, none of these projects uses First Print._`,
  ].join("\n\n");
}

export const evidenceBlocks = (i: Inputs): Record<string, string> => ({
  weather: weatherBlock(i),
  answers: answersBlock(i),
  terms: termsBlock(i),
  correction: correctionBlock(i),
  cancelled: cancelledBlock(i),
  payouts: payoutsBlock(i),
  storm: stormBlock(i),
  landfalls: landfallsBlock(i),
  revision: revisionBlock(i),
  court: courtBlock(i),
  rules: rulesBlock(i),
  feed: feedBlock(i),
  builders: buildersBlock(i),
});
