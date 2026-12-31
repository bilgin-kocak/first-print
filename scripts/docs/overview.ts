/**
 * The README's first half: a storm and a growth figure that each had two numbers, how often that
 * changes an answer, and one real case for each kind of contract.
 */
import { daysToReport, stormName } from "../storm-fixtures";
import { of, part } from "./evidence";
import { aidParts } from "./examples";
import {
  ASKED,
  ESTIMATES,
  answer,
  billions,
  formatPeriod,
  formatValue,
  isoUtc,
  link,
  mainnetTx,
  millions,
  month,
  outcome,
  percent,
  scaled,
  table,
  trillions,
  writeTx,
} from "./format";
import type { Inputs } from "./inputs";

/** Where docs/EVIDENCE.md tells each story. */
const STORY = {
  landfalls: "docs/EVIDENCE.md#how-often-the-final-report-differs",
  often: "docs/EVIDENCE.md#a-revision-often-changes-an-answer-that-was-already-paid",
  terms: "docs/EVIDENCE.md#market-terms-already-say-that-later-revisions-dont-count",
  correction: "docs/EVIDENCE.md#in-2000-one-correction-had-two-answers",
  cancelled: "docs/EVIDENCE.md#in-2025-a-market-settled-before-its-number-existed",
  court: "docs/EVIDENCE.md#it-has-already-been-to-court",
  storm: "docs/EVIDENCE.md#the-bond-that-waited",
  rules: "docs/EVIDENCE.md#the-rule-is-usually-a-sentence",
  builders: "docs/EVIDENCE.md#who-builds-markets-on-stellar-and-what-chainlinks-feeds-give-them",
  feed: "docs/EVIDENCE.md#a-feed-gives-the-latest-number-not-the-estimate",
} as const;

/**
 * How often a hurricane gets two pressures at landfall, and the aid that paid half on each: on the
 * live oracle, or in the last demo run if there is none.
 */
export function stormsBlock(i: Inputs): string {
  const d = i.live?.aids?.length ? i.live : i.demo;
  const { totals, storms } = i.landfalls;
  const lines = new Set<string>();
  const rows = (d?.aids ?? []).map((aid) => {
    const [bulletin, report] = i.storms.filter(
      (s) => s.series === aid.series && s.period === aid.period,
    );
    const [first, second, ...more] = aidParts(i, { ...d!, aids: [aid] });
    if (!bulletin || !report || !first || !second || more.length)
      throw new Error(`the aid “${aid.name}” isn't one half on each figure`);
    for (const part of [first, second]) lines.add(part.line);
    const came = (part: typeof first) => `${part.came} in ${writeTx(d!, part.tx)}`;
    return [
      `${stormName(bulletin)}, ${month(bulletin.released_at)}`,
      `${bulletin.value} mb`,
      came(first),
      `${report.value} mb, ${daysToReport(bulletin, report)} days later`,
      came(second),
    ];
  });
  const [line] = lines;
  if (lines.size !== 1) throw new Error("no storm aid with one line for both halves is on record");
  return [
    `**A hurricane is measured twice.** The US National Hurricane Center gives the pressure at landfall in a bulletin that day, and again in a final report months later. Of ${totals.compared} major hurricanes that came ashore since ${storms[0]!.landfall.at.slice(0, 4)}, **${totals.differ} got another number** (${link("every one", STORY.landfalls)}). Aid that waits for the final number comes late. Aid that pays on the first can go out for a storm that turns out weaker. With First Print a fund can split it. After two real storms, a contract on testnet paid half on each number, with the same line for both: ${line}. The lower the pressure, the stronger the storm.`,
    table(["Storm", "First number", "First half", "Final number", "Second half"], rows),
    "The storms and the figures are real, and the families are test accounts. The center posts no hash of its documents, so storm figures are attested-only: only our keys stand behind them.",
  ].join("\n\n");
}

/** The two estimates, the hash behind each, and what the same question paid on each. */
export function problemBlock(i: Inputs): string {
  const estimates = i.fixtures.filter((f) => f.expected.period === ASKED.period && f.extraction.ok);
  const markets =
    i.demo?.markets.filter(
      (m) => m.series === ASKED.series && m.period === ASKED.period && m.settle,
    ) ?? [];
  const asked = new Set(markets.map((m) => `${m.cmp} ${formatValue(m.series, m.threshold)}`));
  const [question] = asked;
  if (estimates.length < 2 || asked.size !== 1 || !question?.startsWith("Gt ")) {
    throw new Error("the two estimates and one question about them aren't on record");
  }
  return table(
    [
      "Q3 2026 estimate",
      "Released by BEA",
      "Real GDP growth",
      "SHA-256 of BEA's PDF = Commerce's memo",
      `“Above ${question.slice(3)}?” on testnet`,
    ],
    estimates.map((f) => {
      const market = markets.find((m) => answer(m).startsWith(`${f.expected.label} `));
      return [
        ESTIMATES[f.expected.label] ?? f.expected.label,
        f.extraction.released_at ? isoUtc(f.extraction.released_at) : "—",
        `**${formatValue(ASKED.series, f.expected.value)}**`,
        f.posting && f.memo_match ? `✅ ${mainnetTx(f.posting.tx_hash)} on Stellar mainnet` : "no",
        market ? `**${outcome(market)}**, settled in ${writeTx(i.demo!, market.settle!.tx)}` : "—",
      ];
    }),
  );
}

/** How often a later estimate changed an answer that a market had paid already. */
export function oftenBlock(i: Inputs): string {
  const { jobs, growth } = i.answers;
  return `**It changes answers that were already paid.** We compared every question that Kalshi has settled on US jobs and growth with the next two official estimates of the same number. After **${of(jobs, "reports")} jobs reports** and **${of(growth, "reports")} quarters**, a later estimate changed an answer that had already been paid (${link("every question and figure", STORY.often)}).`;
}

/**
 * Who builds for this on Stellar, what the Stellar Development Foundation quoted as uses for
 * Commerce's postings, and what the price feeds there cover.
 */
export function stellarBlock({ demand }: Inputs): string {
  const { postings, builders, relief, feeds } = demand;
  return [
    `- **People build for this here.** On GitHub, **${relief.accounts} accounts have a repository for crop or weather insurance or for disaster aid on Stellar**, and **${builders.accounts} for a prediction market** (${link("how we counted", STORY.builders)}). Whoever pays on an official number has to say which version of it counts.`,
    `- **The foundation named the uses.** Of Commerce's first posting it ${link("wrote", postings.source_url)}: “${postings.available}” It quoted ${part(postings.uses, "real-time prediction markets for macroeconomic developments")} and ${part(postings.also, "tokenized government bonds")}.`,
    `- **A price feed answers another question.** Chainlink and Pyth distribute the latest values on some chains, and a latest value ${link("doesn't say which estimate it is", STORY.feed)}. On Stellar, Chainlink's feeds cover ${link(part(feeds.quote, "nine assets at the time of writing, all priced against USD"), feeds.source_url)}: no growth, no jobs, no storms.`,
  ].join("\n");
}

/** The three policies, and who writes the same rule into a contract today. */
export function policiesBlock(i: Inputs): string {
  const { leave_out, contracts } = i.terms.kalshi;
  return table(
    ["Policy", "Answers with", "Until then", "Who writes this rule by hand today"],
    [
      [
        "`FirstPrint`",
        "The first estimate that wasn't cancelled, once it is `Final`",
        "`Pending`. If a dispute voids the first print, the answer waits for a corrected one. It moves on to the next estimate only if the admin marks the first as cancelled.",
        `${link("The US Treasury", STORY.rules)}, for ${trillions(i.treasury.outstanding.usd_millions)} of inflation-protected bonds`,
      ],
      [
        "`Label(l)`",
        "The estimate named `l`, for example `Label(SECOND)`, once it is `Final`",
        "`Pending`, or `Unavailable` if that release was cancelled",
        `${link("Kalshi on US growth", STORY.rules)}, for ${millions(Number(i.totals.gdp.advance_estimate.volume_contracts))} contracts: the advance estimate`,
      ],
      [
        "`AsOf(t)`",
        "The latest estimate released at or before `t`, once every one of them is `Final` and a grace period has passed. One that is recorded even later still changes the answer, so store the first one you get.",
        "`Pending`",
        `${link("Kalshi's general terms", STORY.terms)}, for ${percent(leave_out.contracts, contracts)} of its trading: what stood when the contract ended`,
      ],
    ],
  );
}

/**
 * Three real cases in which money was paid on one figure and another one would have paid something
 * else, and how much is paid under the same choice today.
 */
export function casesBlock(i: Inputs): string {
  const { bond } = i;
  const { kalshi } = i.cancelled;
  const first = i.fixtures.find((f) => f.expected.period === 20253);
  // The last figure BEA had published when the market settled, one quarter too early.
  const before = i.fixtures.find(
    (f) => f.expected.period === 20252 && scaled(f.expected.value, 1) === String(kalshi.settled_on),
  );
  const { growth, target_argentina, target_courts, payment } = i.court.figures;
  const [bulletin, report] = i.storms.filter((s) => s.storm === bond.storm);
  if (!first || !before || !bulletin || !report) throw new Error("a case is incomplete");
  const { leave_out, contracts } = i.terms.kalshi;
  const onChain = i.terms.polymarket.rules.reduce((total, r) => total + r.volume_usd, 0);
  return [
    table(
      ["Real money, without First Print", "One figure", "The other figure"],
      [
        [
          `**Storm insurance.** ${link(`Mexico's $${bond.usd_millions} million bond`, STORY.storm)} named the final report, and waited ${daysToReport(bulletin, report)} days for it.`,
          `${bulletin.value} mb that evening: would be **$${bond.usd_millions} million**`,
          `${report.value} mb in the final report: **$${bond.usd_millions_paid} million** paid`,
        ],
        [
          `**Bonds linked to growth.** ${link("Did Argentina owe", STORY.court)} its bondholders for 2013? Growth was ${growth.value}. The target was written in old prices, and one clause could be read two ways.`,
          `Target ${target_argentina.value}: **nothing** owed`,
          `Target ${target_courts.value}: about **${payment.value}** owed, two courts said`,
        ],
        [
          `**Prediction markets.** ${link("Kalshi asked", STORY.cancelled)}: “${kalshi.flipped.question}” The estimate that its rule named was cancelled, and the market settled on the number of the quarter before.`,
          `${kalshi.settled_on}%, for ${formatPeriod(before.expected.period)}: settled **${kalshi.flipped.result.toUpperCase()}**`,
          `${scaled(first.expected.value, 1)}%, a month later: would be **YES**`,
        ],
      ],
    ),
    `The same choice is in the terms of ${trillions(i.treasury.outstanding.usd_millions)} of US inflation-protected bonds, in the terms behind ${link(`**${percent(leave_out.contracts, contracts)} of everything traded on Kalshi**`, STORY.terms)}, and in the rules of Polymarket events with **$${billions(onChain)}** traded in a year. There it is ${link("a sentence", STORY.rules)} that people apply. A contract can't read a sentence. First Print makes the version a contract parameter, and the oracle enforces it.`,
  ].join("\n\n");
}
