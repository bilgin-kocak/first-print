import type { ReactNode } from "react";
import { EXPLORER } from "@first-print/core";
import court from "../../../../fixtures/cases/argentina-gdp-2013.json";
import bond from "../../../../fixtures/cases/mexico-storm-bond-2015.json";
import correction from "../../../../fixtures/cases/us-cpi-error-2000.json";
import cancelled from "../../../../fixtures/markets/gdp-q3-2025.json";
import stellarDemand from "../../../../fixtures/markets/stellar-demand.json";
import tips from "../../../../fixtures/rules/us-tips.json";
import { REPO_URL } from "../config";
import { GDP, STORM_DOCS, release, type Deployment } from "../data";
import { BONDS, KALSHI_CONTRACTS, STELLAR_DEBT } from "../demand";
import { STORM } from "../figures";
import { day, oneLine, scaled, xlm } from "../format";
import { askLink } from "../links";
import { paidNotes } from "../notes";
import { askablePeriods } from "../question";
import { Evidence } from "./Evidence";
import { Heat } from "./Heat";
import { Revision } from "./Revision";
import { Rules } from "./Rules";
import { Ext, Fold, Section, Stamp } from "./ui";

interface Side {
  name: string;
  figure: string;
  /** What that figure meant for the money. */
  so: string;
}

interface Case {
  who: string;
  size: string;
  question: string;
  /** The figure that came first or was wrong, in red, and the other one, in blue. */
  sides: readonly [Side, Side];
  text: string;
  /** What the same choice looks like on First Print. */
  rule: ReactNode;
  links: ReactNode;
}

/**
 * One case for each kind of contract that pays on official figures, from the documents in fixtures/
 * (`pnpm fetch:evidence`).
 */
function cases(deployments: readonly Deployment[]): Case[] {
  const { kalshi } = cancelled;
  const first = release(20253, "INITIAL")!.extraction;
  const { growth, target_argentina, target_courts, payment } = court.figures;
  const notes = paidNotes(deployments.find((d) => d.kind === "demo")).map((n) => xlm(n.pay.amount));
  const [bulletin, report] = STORM_DOCS as [
    (typeof STORM_DOCS)[number],
    (typeof STORM_DOCS)[number],
  ];
  return [
    {
      who: "Prediction markets",
      size: `${KALSHI_CONTRACTS.both} contracts traded on Kalshi’s US growth and jobs markets`,
      question: `“${kalshi.flipped.question}”`,
      sides: [
        {
          name: `Kalshi, ${day(kalshi.settled_at)}`,
          figure: `${kalshi.settled_on}%`,
          so: `Settled ${kalshi.flipped.result.toUpperCase()}`,
        },
        {
          name: `BEA, ${day(first.released_at!)}`,
          figure: `${scaled(first.value!, GDP.scale)}%`,
          so: "Would be YES",
        },
      ],
      text: `The estimate its rule named was cancelled. The market settled anyway, on the ${kalshi.settled_on}% of the quarter before.`,
      rule: "a market on the cancelled estimate refunds everyone, and one on the first figure BEA published pays YES. We replayed both on testnet.",
      links: <a href="#evidence">Day by day, with the replay</a>,
    },
    {
      who: "Bonds linked to growth or inflation",
      size: `${BONDS} of US inflation-protected bonds`,
      question: "Did Argentina owe its bondholders for 2013?",
      sides: [
        { name: "Target as Argentina read it", figure: target_argentina.value, so: "Nothing owed" },
        {
          name: "Target as the courts read it",
          figure: target_courts.value,
          so: `${payment.value} owed`,
        },
      ],
      text: `Growth was ${growth.value}. The target was written in old prices, the statistics had moved to new ones, and one clause could be read two ways.`,
      rule:
        notes.length === 2 ? (
          <>
            two notes with the same terms <a href="#note">paid {notes.join(" and ")} XLM</a>, each
            on the estimate it named.
          </>
        ) : (
          "paying on the first print is the rule the US Treasury wrote for its own bonds."
        ),
      links: (
        <>
          <a href="#court">The case</a>
          <a href="#rules">The Treasury’s rule</a>
        </>
      ),
    },
    {
      who: "Storm insurance",
      size: `Over $${bond.market.usd_billions} billion of catastrophe bonds outstanding`,
      question: "What did Mexico’s bond pay after Hurricane Patricia?",
      sides: [
        {
          name: `Bulletin, ${oneLine(day(bulletin.released_at))}`,
          figure: `${bulletin.value} mb`,
          so: `Would be $${bond.usd_millions} million`,
        },
        {
          name: `Final report, ${oneLine(day(report.released_at))}`,
          figure: `${report.value} mb`,
          so: `Paid $${bond.usd_millions_paid} million`,
        },
      ],
      text: "Its terms named the final report. Both figures are on the live oracle, as attested-only: no government hash backs them.",
      rule: "a contract that names the final report waits for it, as the bond did.",
      links: (
        <>
          {deployments[0] &&
            askablePeriods(deployments[0], STORM.series).includes(bulletin.period) && (
              <a href={askLink(STORM, bulletin.period)}>Ask the oracle</a>
            )}
          <Ext href={bond.terms.version.source_url}>The bond’s terms</Ext>
          <Ext href={bond.paid.confirmed.source_url}>The payout</Ext>
        </>
      ),
    },
  ];
}

/** One correction with two answers: the bonds kept the first figure, and the pensions got the rest. */
function Pensions() {
  const { increase, law, payment } = correction.pensions;
  return (
    <Fold
      id="pensions"
      title="In 2000 the US paid pensioners the difference"
      say={`About ${payment.people} people, after an act of Congress`}
    >
      <p className="fold-say">
        The US found an error in its consumer price index. Pensions had risen by {increase.paid},
        and with the corrected index it would have been {increase.corrected}. Bonds that follow the
        same index stayed on the first figures, because their rules said so. For pensions, a law of{" "}
        {day(law.date)} paid the difference. <a href="#swap">A swap</a> does that by itself.{" "}
        <Ext href={`${REPO_URL}/blob/main/docs/EVIDENCE.md#in-2000-one-correction-had-two-answers`}>
          The sources
        </Ext>
      </p>
    </Fold>
  );
}

/**
 * What the data is for on Stellar, in its foundation's words, the markets people build there, and
 * the bonds that are there already (`pnpm fetch:evidence stellar rules`).
 */
function OnStellar() {
  const { postings, debt, builders, feeds } = stellarDemand;
  const { on_stellar: fund } = tips;
  return (
    <div className="wide-card on-stellar" role="group" aria-labelledby="on-stellar-h">
      <div>
        <h3 id="on-stellar-h">On Stellar</h3>
        <p>
          When Commerce posted its first hash there, the Stellar Development Foundation{" "}
          <Ext href={postings.source_url}>quoted the uses</Ext>: “real-time prediction markets for
          macroeconomic developments” and “tokenized government bonds” are among them. Nothing in
          this row uses First Print yet.
        </p>
      </div>
      <div>
        <p className="case-figure">{builders.accounts}</p>
        <p>
          GitHub accounts{" "}
          <Ext
            href={`${REPO_URL}/blob/main/docs/EVIDENCE.md#who-builds-markets-on-stellar-and-what-chainlinks-feeds-give-them`}
          >
            publish a prediction market
          </Ext>{" "}
          for Stellar. Chainlink’s feeds there{" "}
          <Ext href={feeds.source_url}>cover “nine assets”</Ext>, all priced in dollars.
        </p>
      </div>
      <div>
        <p className="case-figure">{STELLAR_DEBT}</p>
        <p>
          of government debt had tokens there at the end of {debt.quarter}, by{" "}
          <Ext href={debt.source_url}>Blockworks’ count</Ext>
        </p>
      </div>
      <div>
        <p className="case-figure">{fund.accounts}</p>
        <p>
          accounts are approved to hold the{" "}
          <Ext href={EXPLORER.pubnetAsset(fund.asset_code, fund.asset_issuer)}>{fund.name}</Ext>, a
          token for US inflation-protected bonds
        </p>
      </div>
    </div>
  );
}

/** Who has the problem: one real case each, and the longer stories behind them. */
export function Cases({ deployments }: { deployments: readonly Deployment[] }) {
  return (
    <Section
      id="cases"
      tint
      title="Who needs this"
      say={
        <>
          Anyone whose contract pays on an official number. In each of these cases there were two
          figures to pay on, and two outcomes. None of them used First Print.
        </>
      }
    >
      <ul className="cases">
        {cases(deployments).map((c) => (
          <li key={c.who} aria-label={c.who}>
            <div>
              <h3>{c.who}</h3>
              <p className="quiet">{c.size}</p>
            </div>
            <p className="case-question">{c.question}</p>
            <div className="case-sides">
              {c.sides.map((s, i) => (
                <div key={s.figure}>
                  <p className="case-name">{s.name}</p>
                  <p className="case-figure">{s.figure}</p>
                  <Stamp is={i ? "YES" : "NO"}>{s.so}</Stamp>
                </div>
              ))}
            </div>
            <p>{c.text}</p>
            <div className="case-rule">
              <p>
                <span>On First Print:</span> {c.rule}
              </p>
              <p className="links">{c.links}</p>
            </div>
          </li>
        ))}
      </ul>
      <OnStellar />
      <div className="folds">
        <Heat />
        <Evidence deployments={deployments} />
        <Rules />
        <Revision />
        <Pensions />
      </div>
    </Section>
  );
}
