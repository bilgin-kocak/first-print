import type { CSSProperties, ReactNode } from "react";
import { EXPLORER } from "@first-print/core";
import court from "../../../../fixtures/cases/argentina-gdp-2013.json";
import current from "../../../../fixtures/markets/gdp-q3-2026.json";
import kalshiTotals from "../../../../fixtures/markets/kalshi-totals.json";
import guide from "../../../../fixtures/rules/bls-price-adjustment.json";
import swapIndices from "../../../../fixtures/rules/inflation-swaps.json";
import tips from "../../../../fixtures/rules/us-tips.json";
import { BONDS, KALSHI_CONTRACTS, KALSHI_TERMS, POLYMARKET } from "../demand";
import { yesNo } from "../question";
import { Ext, Fold, Stamp } from "./ui";

interface Rule {
  size: string;
  who: string;
  /** Where money that follows this rule already is on Stellar. */
  onStellar?: ReactNode;
  words: string;
  source: { href: string; name: string };
  policy: ReactNode;
}

/**
 * Who already follows an official figure, what depends on it, and the sentence that says which one
 * counts.
 */
function rules(): Rule[] {
  const { regulation, on_stellar: fund } = tips;
  const { indices, name_a_version, source_url } = swapIndices.list;
  const pair =
    swapIndices.both.find((p) => p.revised.code === "EUR-EXT-R-CPI") ?? swapIndices.both[0]!;
  const index = (name: string) => name.split(": ").at(-1);
  return [
    {
      size: "Trillions of dollars",
      who: "over the lifetimes of agreements tied to the US producer price index, by the estimate of the agency that publishes it",
      words: `The agency’s advice to contract writers: “${guide.version}”`,
      source: { href: guide.source_url, name: "Bureau of Labor Statistics guide" },
      policy: (
        <>
          <code>AsOf(date)</code>, or else <code>FirstPrint</code> or a later <code>Label</code>
        </>
      ),
    },
    {
      size: BONDS,
      who: "in US Treasury inflation-protected bonds",
      onStellar: (
        <>
          A fund that tracks them is already a token on Stellar mainnet:{" "}
          <Ext href={EXPLORER.pubnetAsset(fund.asset_code, fund.asset_issuer)}>{fund.name}</Ext>,
          with {fund.accounts} approved accounts.
        </>
      ),
      words: `“${regulation.revised}”`,
      source: { href: regulation.source_url, name: "31 CFR Part 356" },
      policy: <code>FirstPrint</code>,
    },
    {
      size: KALSHI_TERMS.share,
      who: `of everything traded on Kalshi: ${KALSHI_TERMS.contracts} contracts on sports, crypto prices, elections, the weather and more`,
      words: `“${KALSHI_TERMS.sentence}”`,
      source: { href: KALSHI_TERMS.largest, name: "Kalshi’s terms for crypto prices" },
      policy: (
        <>
          <code>AsOf(date)</code>, with the contract’s end as the date
        </>
      ),
    },
    {
      size: POLYMARKET.volume,
      who: `traded on Polymarket, which pays out on chain. Of its ${POLYMARKET.events} largest events of the past year, ${POLYMARKET.named} say if a later correction counts.`,
      words: `“${POLYMARKET.largest.sentence}”`,
      source: {
        href: `https://polymarket.com/event/${POLYMARKET.largest.slug}`,
        name: `Polymarket on ${POLYMARKET.largest.title.split(" - ")[0]}`,
      },
      policy: (
        <>
          <code>AsOf(date)</code>, with the settlement as the date
        </>
      ),
    },
    {
      size: `${name_a_version} of ${indices}`,
      who: "index names for inflation swaps say which figure they follow",
      words: `“${index(pair.non_revised.name)}” is one index. “${index(pair.revised.name)}” is another.`,
      source: { href: source_url, name: "FpML’s list" },
      policy: (
        <>
          <code>FirstPrint</code> or a later <code>Label</code>
        </>
      ),
    },
    {
      size: KALSHI_CONTRACTS.gdp,
      who: `contracts on ${kalshiTotals.gdp.advance_estimate.markets} Kalshi GDP markets`,
      words: `“${current.kalshi.rule}”`,
      source: { href: current.kalshi.source_url, name: "Kalshi API record" },
      policy: <code>Label(ADV)</code>,
    },
  ];
}

/**
 * One official figure, two readings of the contract: a bond case, with every figure linked to its
 * paragraph in the judgment.
 */
function CourtCase() {
  const { growth, target_argentina, target_courts, payment } = court.figures;
  const courtName = (citation: string) =>
    court.judgments.find((j) => j.citation === citation)?.court.split(",")[0];
  const readings = [
    {
      name: "The courts’ reading",
      target: target_courts,
      yes: true,
      owed: `About ${payment.value}, plus interest`,
      paras: `paras ${target_courts.paragraph}–${payment.paragraph}`,
    },
    {
      name: "Argentina’s reading",
      target: target_argentina,
      yes: false,
      owed: "Nothing owed",
      paras: `para ${target_argentina.paragraph}`,
    },
  ];
  const figures = [growth, ...readings.map((r) => r.target)].map((f) => parseFloat(f.value));
  const end = Math.ceil(Math.max(...figures));
  const at = (value: string) => `${((parseFloat(value) / end) * 100).toFixed(2)}%`;
  return (
    <article id="court" className="court" aria-label="Argentina’s GDP-linked bonds">
      <div className="court-say">
        <h3>Official growth for 2013 was {growth.value}. Did Argentina owe its bondholders?</h3>
        <p>
          The bonds paid for a year only if growth beat a target written in 1993 prices. In 2014 the
          statistics agency moved to 2004 prices, and it never published full-year 2013 in the old
          ones. One clause said how to adjust the target, and the two sides read it differently.
        </p>
        <p className="quiet">
          Palladian Partners v Argentina:{" "}
          {court.judgments.map((j, i) => (
            <span key={j.citation}>
              {i > 0 && ", upheld in "}
              <Ext href={j.url}>{j.citation}</Ext>
            </span>
          ))}
        </p>
      </div>
      <div>
        <div
          className="line-chart"
          aria-hidden="true"
          style={{ "--growth": at(growth.value) } as CSSProperties}
        >
          <span className="line-bar">
            {growth.value} <span>growth</span>
          </span>
          {readings.map((r) => (
            <span
              key={r.name}
              className={`line-target ${r.yes ? "is-yes" : "is-no"}`}
              style={{ left: at(r.target.value) }}
            >
              <span>{r.target.value}</span>
            </span>
          ))}
          <span className="line-zero">0%</span>
          <span className="line-end">{end}%</span>
        </div>
        <div className="readings">
          {readings.map((r) => (
            <div key={r.name} className="side">
              <span className="side-name">{r.name} of the target</span>
              <span className="side-value">{r.target.value}</span>
              <Stamp is={yesNo(r.yes)} />
              <span className="side-owed">{r.owed}</span>
              <span className="quiet">
                {courtName(r.target.citation)}, <Ext href={r.target.url}>{r.paras}</Ext>
              </span>
            </div>
          ))}
        </div>
      </div>
    </article>
  );
}

/**
 * The same choice in other people's contracts, quoted from fixtures/ (`pnpm fetch:evidence`), and
 * what an unclear one cost.
 */
export function Rules() {
  return (
    <Fold
      id="rules"
      title="Today the rule is a sentence in the terms"
      say={`${KALSHI_TERMS.share} of everything traded on Kalshi pays by one`}
    >
      <p className="fold-say">
        Contracts on official statistics already say which figure counts. Someone has to read the
        sentence, and decide what to do when it doesn’t fit what happened.
      </p>
      <ul className="sentences">
        {rules().map((r) => (
          <li key={r.who}>
            <div>
              <p className="sentence-size">{r.size}</p>
              <p>{r.who}</p>
              {r.onStellar && <p className="sentence-stellar">{r.onStellar}</p>}
            </div>
            <div>
              <p>{r.words}</p>
              <p className="quiet">
                <Ext href={r.source.href}>{r.source.name}</Ext>
              </p>
            </div>
            <p className="sentence-policy">
              <span>On First Print</span> {r.policy}
            </p>
          </li>
        ))}
      </ul>
      <CourtCase />
      <p className="fold-end">
        On First Print that sentence is a contract parameter, <code>FirstPrint</code> or{" "}
        <code>Label(SECOND)</code>, fixed before any money moves. Later figures can’t replace it. If
        the figure never comes out, the market refunds everyone after its deadline.{" "}
        <span className="quiet">None of these contracts use First Print.</span>
      </p>
    </Fold>
  );
}
