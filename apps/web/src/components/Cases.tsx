import type { ReactNode } from "react";
import court from "../../../../fixtures/cases/argentina-gdp-2013.json";
import bond from "../../../../fixtures/cases/mexico-storm-bond-2015.json";
import cancelled from "../../../../fixtures/markets/gdp-q3-2025.json";
import stellarDemand from "../../../../fixtures/markets/stellar-demand.json";
import { REPO_URL } from "../config";
import { GDP, PATRICIA, firstOut, release, stormDoc, type Deployment } from "../data";
import { BONDS, KALSHI_CONTRACTS, STELLAR_DEBT } from "../demand";
import { STORM } from "../figures";
import { day, oneLine, scaled, xlm } from "../format";
import { askLink, onMore } from "../links";
import { paidNotes } from "../notes";
import { askablePeriods } from "../question";
import { Ext, Section, Stamp } from "./ui";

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
  const bulletin = stormDoc(PATRICIA, "UPDATE")!;
  const report = stormDoc(PATRICIA, "REPORT")!;
  return [
    {
      who: "Storm insurance and aid",
      size: `Over $${bond.market.usd_billions} billion of catastrophe bonds outstanding`,
      question: "What did Mexico’s bond pay after Hurricane Patricia?",
      sides: [
        {
          name: `Bulletin, ${oneLine(day(bulletin.released_at))}`,
          figure: `${bulletin.value} mb`,
          so: `Would be $${bond.usd_millions} million`,
        },
        {
          name: `Final report, ${oneLine(day(firstOut(report)))}`,
          figure: `${report.value} mb`,
          so: `Paid $${bond.usd_millions_paid} million`,
        },
      ],
      text: "Its terms named the final report. Both figures are on the live oracle, as attested-only: no government hash backs them.",
      rule: (
        <>
          a contract can wait for the final report, as the bond did, or{" "}
          <a href={onMore("#aid")}>pay half on each number</a>.
        </>
      ),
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
  ];
}

const BUILDERS = `${REPO_URL}/blob/main/docs/EVIDENCE.md#who-builds-markets-on-stellar-and-what-chainlinks-feeds-give-them`;

/**
 * What the data is for on Stellar, in its foundation's words, who builds for it there, and the
 * bonds that are there already (`pnpm fetch:evidence stellar`).
 */
function OnStellar() {
  const { postings, debt, builders, relief, feeds } = stellarDemand;
  return (
    <div className="wide-card on-stellar" role="group" aria-labelledby="on-stellar-h">
      <div>
        <h3 id="on-stellar-h">On Stellar</h3>
        <p>
          When Commerce posted its first hash there, the Stellar Development Foundation{" "}
          <Ext href={postings.source_url}>quoted the uses</Ext>: “real-time prediction markets for
          macroeconomic developments” and “tokenized government bonds” are among them.
        </p>
      </div>
      <div>
        <p className="case-figure">{relief.accounts}</p>
        <p>
          GitHub accounts <Ext href={BUILDERS}>have a repository</Ext> for crop or weather insurance
          or for disaster aid on Stellar
        </p>
      </div>
      <div>
        <p className="case-figure">{builders.accounts}</p>
        <p>
          have one for a prediction market. Chainlink’s feeds there{" "}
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
    </div>
  );
}

/** Who has the problem: one real case each. Records.tsx has the longer stories behind them. */
export function Cases({ deployments }: { deployments: readonly Deployment[] }) {
  return (
    <Section
      id="cases"
      tint
      title="Who needs this"
      say={
        <>
          Anyone whose contract pays on an official number. In each of the three cases below there
          were two figures to pay on, and two outcomes.
        </>
      }
    >
      <OnStellar />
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
    </Section>
  );
}
