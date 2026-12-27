/**
 * The README's first half: the problem in numbers, how often it decides, and one real case for each
 * kind of contract.
 */
import { JOBS_MEASURE, buckets } from "@first-print/core";
import { of, part } from "./evidence";
import {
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
  unixUtc,
  writeTx,
  xlm,
} from "./format";
import type { Inputs } from "./inputs";

/** The quarter whose two estimates the README opens with. */
export const ASKED = { series: "US_REAL_GDP_SAAR", period: 20263 } as const;

const SITE = "https://bilgin-kocak.github.io/first-print/";

/** Where docs/EVIDENCE.md tells each story. */
const STORY = {
  often: "docs/EVIDENCE.md#a-revision-often-changes-an-answer-that-was-already-paid",
  terms: "docs/EVIDENCE.md#market-terms-already-say-that-later-revisions-dont-count",
  correction: "docs/EVIDENCE.md#in-2000-one-correction-had-two-answers",
  cancelled: "docs/EVIDENCE.md#in-2025-a-market-settled-before-its-number-existed",
  court: "docs/EVIDENCE.md#it-has-already-been-to-court",
  storm: "docs/EVIDENCE.md#in-2015-a-storm-bond-had-two-figures-to-pay-on",
  revision: "docs/EVIDENCE.md#in-2023-a-revision-threw-off-a-live-contract",
  rules: "docs/EVIDENCE.md#the-rule-is-usually-a-sentence",
  builders: "docs/EVIDENCE.md#who-builds-markets-on-stellar-and-what-chainlinks-feeds-give-them",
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

/** What the same choice was worth to two notes, and that a swap on the revision paid the rest. */
export function couponsBlock(i: Inputs): string {
  const [first, second] = ["FirstPrint", "Label(SECOND)"].map(
    (p) => i.demo?.notes?.find((n) => n.policy === p && n.period === ASKED.period)?.pay,
  );
  const swap = i.demo?.swaps?.find(
    (s) => s.period === ASKED.period && s.from === "FirstPrint" && s.to === "Label(SECOND)",
  )?.settle;
  if (
    !first ||
    !second ||
    !swap ||
    BigInt(first.amount) + BigInt(swap.amount) !== BigInt(second.amount)
  ) {
    throw new Error("two notes and a swap that pays the difference aren't on record");
  }
  const paid = (p: { amount: string; tx: string }) =>
    writeTx(i.demo!, p.tx, `${xlm(p.amount)} XLM`);
  return `The same choice sets what a bond pays. On testnet, two GDP-linked notes with the same terms paid ${paid(first)} on the first print and ${paid(second)} on the second estimate, and a [swap on the revision](docs/EXAMPLES.md#a-swap-on-the-revision) paid the ${paid(swap)} between them: **${xlm(first.amount)} + ${xlm(swap.amount)} = ${xlm(second.amount)}**.`;
}

/** The live offer of cover whose figures are still to come, if there is one. */
function openCover(d: Inputs["live"]): string {
  const c = d?.covers?.find((x) => !x.settle);
  const first = d?.vintages.find(
    (v) => v.series === c?.series && v.period === c.period && c.paid_on === `Label(${v.label})`,
  );
  if (!c || !first) return "";
  const answer = (yes: boolean) => (yes ? "YES" : "NO");
  const yes = BigInt(first.value) > BigInt(c.threshold);
  return ` One offer is open on testnet: [“${c.question}”](${SITE}#cover-next) The first figure, ${formatValue(c.series, first.value)}, says ${answer(yes)}. The contract sells until ${unixUtc(c.sales_close_at)}, a minute before the first revision, and pays if a later figure says ${answer(!yes)}. No agency posts a hash of jobs figures, so they are attested-only.`;
}

export function oftenBlock(i: Inputs): string {
  const { jobs, growth } = i.answers;
  const closest = buckets(jobs.reports, JOBS_MEASURE)[0]!;
  const [changed, followed] = [
    jobs.changed.questions + growth.changed.questions,
    jobs.followed.questions + growth.followed.questions,
  ];
  return `We compared every question that Kalshi has settled on US jobs and growth with the next two official estimates of the same number. After **${of(jobs, "reports")} jobs reports** and **${of(growth, "reports")} quarters**, a later estimate changed an answer that had already been paid. Counted by question, that is ${changed} of ${followed}, or ${Math.round((100 * changed) / followed)}% ([every question and figure](${STORY.often})). Close calls change most: where the first jobs figure was within 25,000 of the line, ${closest.changed} of ${closest.asked} answers did.\n\nThat gap can be covered. [A contract](docs/EXAMPLES.md#cover-against-a-revision) takes a price now and pays in full if a later figure changes the answer. It has to compare several versions of one number, which a feed of the latest value can't give it.${openCover(i.live)}`;
}

/**
 * What the Stellar Development Foundation quoted as uses for Commerce's postings, the government
 * debt already on Stellar, and the prediction markets people publish for it.
 */
export function stellarBlock({ demand }: Inputs): string {
  const { postings, debt, builders, feeds } = demand;
  const us = (debt.us.usd_millions / 1000).toFixed(2);
  const uses = [
    `Of Commerce's first posting, the Stellar Development Foundation ${link("wrote", postings.source_url)}: “${postings.available}”`,
    `Among the uses it quoted are ${part(postings.uses, "real-time prediction markets for macroeconomic developments")} and ${part(postings.also, "tokenized government bonds")}.`,
    `Government debt is there already: when ${debt.quarter} closed, ${link("Blockworks counted", debt.source_url)} tokens for **$${us} billion** of US Treasury debt and **$${debt.other.usd_millions} million** of other governments' debt.`,
    "A bond that pays by growth or inflation, like a market on either, has to say which version of the figure counts.",
  ];
  const markets = [
    `The markets are being built already. On GitHub, **${builders.accounts} accounts publish a prediction market for Stellar**, and ${builders.active.accounts} of them have changed theirs since the start of ${month(builders.active.since)} (${link("how we counted", STORY.builders)}).`,
    `When Chainlink's feeds came to Stellar in ${month(feeds.launch.date)}, the foundation ${link("named prediction markets", feeds.launch.source_url)} among the uses. ${link("Its guide", feeds.source_url)} lists feeds for ${part(feeds.quote, "nine assets at the time of writing, all priced against USD")}.`,
    "None of those prices can settle a market on growth, inflation or jobs.",
  ];
  return [uses.join(" "), markets.join(" ")].join("\n\n");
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
        "`Pending`. If a dispute voids the first print, the answer waits for a corrected one. It never moves on to the second estimate.",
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
 * One real case for each kind of contract that pays on an official number, with both figures it
 * could have paid on.
 */
export function casesBlock(i: Inputs): string {
  const { kalshi } = i.cancelled;
  const { bond, storms, revision } = i;
  const first = i.fixtures.find((f) => f.expected.period === 20253);
  // The last figure BEA had published when the market settled, one quarter too early.
  const before = i.fixtures.find(
    (f) => f.expected.period === 20252 && scaled(f.expected.value, 1) === String(kalshi.settled_on),
  );
  const { growth, target_argentina, target_courts, payment } = i.court.figures;
  const [bulletin, report] = storms;
  if (!first || !before || !bulletin || !report) throw new Error("a case is incomplete");
  const target = (figure: string) => `$${Number(figure).toFixed(3)}`;
  const { leave_out, contracts } = i.terms.kalshi;
  const { events, rules } = i.terms.polymarket;
  const onChain = (what: "events" | "volume_usd") => rules.reduce((total, r) => total + r[what], 0);
  return [
    table(
      ["Who pays on an official number", "One figure", "The other figure", "On First Print"],
      [
        [
          `**Pensions and savings bonds.** In 2000 the US ${link("found an error", STORY.correction)} in the price index that both follow.`,
          "As first published: the **bonds** stayed on it, because their rules said so",
          `Corrected: about **${i.correction.pensions.payment.people} people** were paid the difference, after an act of Congress`,
          "The bonds' rule is one parameter. A swap pays the difference between two versions by itself.",
        ],
        [
          `**Prediction markets.** ${link("Kalshi asked", STORY.cancelled)}: “${kalshi.flipped.question}” BEA cancelled the estimate that its rule named. The market settled anyway, on the ${kalshi.settled_on}% of ${formatPeriod(before.expected.period)}.`,
          `${kalshi.settled_on}%: settled **${kalshi.flipped.result.toUpperCase()}**`,
          `${scaled(first.expected.value, 1)}%, a month later: would be **YES**`,
          "A market on the cancelled estimate refunds everyone. One on the first figure BEA published pays YES.",
        ],
        [
          `**Contracts that follow an index.** ${link("Ampleforth's token", STORY.revision)} on Ethereum follows a dollar target. BEA revised its price index and moved the base year, and the contract kept the old base.`,
          `${target(revision.wrong.target)}: **wrong** for ${revision.wrong.runs} days`,
          `${target(revision.wrong.corrected)}, after a token vote`,
          "A contract that asks for both months as of one date gets two figures on one scale.",
        ],
        [
          `**Storm insurance.** What did ${link(`Mexico's $${bond.usd_millions} million bond`, STORY.storm)} pay after Hurricane Patricia? Its terms named the final report.`,
          `${bulletin.value} mb that evening: would be **$${bond.usd_millions} million**`,
          `${report.value} mb in the final report: **$${bond.usd_millions_paid} million** paid`,
          "A contract that names the final report waits for it, as the bond did.",
        ],
        [
          `**Bonds linked to growth or inflation.** ${link("Did Argentina owe", STORY.court)} its bondholders for 2013? Growth was ${growth.value}. The target was written in old prices, and one clause could be read two ways.`,
          `Target ${target_argentina.value}: **nothing** owed`,
          `Target ${target_courts.value}: about **${payment.value}** owed, two courts said`,
          "The series, the quarter and the version are fixed when the note is issued.",
        ],
      ],
    ),
    `None of them used First Print. The same choice stands in the terms of ${trillions(i.treasury.outstanding.usd_millions)} of US inflation-protected bonds, and in the terms behind ${link(`**${percent(leave_out.contracts, contracts)} of everything traded on Kalshi**`, STORY.terms)}, ${billions(leave_out.contracts)} contracts on sports, crypto prices, elections, the weather and more. On Polymarket, which pays out on chain, ${onChain("events")} of the ${events} largest events of the past year have it in their rules, with **$${billions(onChain("volume_usd"))}** traded. Today that choice is ${link("a sentence", STORY.rules)} that people apply. A contract that settles by itself can't read a sentence. First Print makes the version a contract parameter, and the oracle enforces it.`,
  ].join("\n\n");
}
