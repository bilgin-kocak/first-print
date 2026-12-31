/**
 * The README's first half: how often official numbers change, a growth figure that had two, and one
 * real case for each kind of contract. The evening it opens with is in paris.ts.
 */
import { daysToReport } from "../storm-fixtures";
import { of } from "./evidence";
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
  outcome,
  part,
  percent,
  scaled,
  table,
  thousands,
  trillions,
  writeTx,
} from "./format";
import type { Inputs } from "./inputs";

/** Where docs/EVIDENCE.md tells each story. */
const STORY = {
  weather: "docs/EVIDENCE.md#bets-on-the-weather",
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

/** Two pressures of a storm that lie this far apart aren't the same one rounded. */
const CLEAR_MB = 3;

/** How often three kinds of official numbers change after the first one is out. */
export function oftenBlock(i: Inputs): string {
  const { jobs, growth } = i.answers;
  const both = (what: "changed" | "followed") => jobs[what].questions + growth[what].questions;
  const { highs, polymarket } = i.weather;
  const { totals, storms } = i.landfalls;
  const year = (s: (typeof storms)[number]) => s.landfall.at.slice(0, 4);
  const clear = storms.filter((s) => Math.abs(s.final.mb - s.first.mb) >= CLEAR_MB).length;
  const count = (n: number) => thousands(String(n));
  return [
    "**It isn't only Paris.** Official numbers often change after they first come out, and some contracts have paid by then:",
    [
      `- **Temperatures.** In ${highs.cities.length} US cities the evening report has the day's high so far. By the next morning it was another one on **${count(highs.changed_by_morning)} of ${count(highs.days)} days** (${link("where and when", STORY.weather)}). For ${polymarket.from} to ${polymarket.to}, Polymarket shows a volume of $${millions(polymarket.volume_usd)} on cities' daily highs and lows.`,
      `- **Jobs and growth.** **${both("changed")} of ${both("followed")} times**, a later estimate gave another answer than the one that Kalshi had paid by its rules. It happened after ${of(jobs, "reports")} US jobs reports and ${of(growth, "reports")} quarters of growth (${link("every question", STORY.often)}).`,
      `- **Hurricanes.** Of ${totals.compared} major ones that came ashore from ${year(storms[0]!)} to ${year(storms.at(-1)!)}, **${totals.differ} have another air pressure** in the final report, months after the first bulletin, and ${clear} of them by ${CLEAR_MB} millibars or more (${link("every storm", STORY.landfalls)}).`,
    ].join("\n"),
  ].join("\n\n");
}

/** Who builds on Stellar what pays on official numbers. */
export function audienceBlock({ demand: { builders, relief } }: Inputs): string {
  return `**Who needs it:** anyone whose contract pays on an official number, because it has to say which version of the number counts. On GitHub, **${builders.accounts} accounts have a repository for a prediction market on Stellar**, and **${relief.accounts} for crop or weather insurance or for disaster aid** (${link("how we counted", STORY.builders)}).`;
}

/**
 * What the Stellar Development Foundation quoted as uses for Commerce's postings, and what the
 * price feeds on Stellar cover.
 */
export function stellarBlock({ demand }: Inputs): string {
  const { postings, feeds } = demand;
  return [
    `- **The foundation has quoted the uses.** Of Commerce's first posting it ${link("wrote", postings.source_url)}: “${postings.available}” It quoted Cointelegraph, which names ${part(postings.uses, "real-time prediction markets for macroeconomic developments")} and ${part(postings.also, "tokenized government bonds")}.`,
    `- **A price feed answers another question.** On some chains Chainlink has the latest figure of US growth, and a latest value ${link("doesn't say which estimate it is", STORY.feed)}. On Stellar its feeds covered ${link(part(feeds.quote, "nine assets at the time of writing, all priced against USD"), feeds.source_url)} on ${feeds.date}: no growth, no jobs, no storms.`,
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
          `**Prediction markets.** ${link("Kalshi asked", STORY.cancelled)}: “${kalshi.flipped.question}” The estimate that its rule named was cancelled. The market settled at ${kalshi.settled_on}%, the same as BEA's number for ${formatPeriod(before.expected.period)}.`,
          `${kalshi.settled_on}%: settled **${kalshi.flipped.result.toUpperCase()}**`,
          `${scaled(first.expected.value, 1)}%, a month later: would be **YES**`,
        ],
      ],
    ),
    `The same choice is in the terms of ${trillions(i.treasury.outstanding.usd_millions)} of US inflation-protected bonds, in the terms behind ${link(`**${percent(leave_out.contracts, contracts)} of everything traded on Kalshi**`, STORY.terms)}, and in the rules of Polymarket events with a volume of **$${billions(onChain)}** in a year. There it is ${link("a sentence", STORY.rules)} that people apply. A contract can't read a sentence. First Print makes the version a contract parameter, and the oracle enforces it.`,
  ].join("\n\n");
}
