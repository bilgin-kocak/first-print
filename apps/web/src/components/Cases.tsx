import type { ReactNode } from "react";
import bond from "../../../../fixtures/cases/mexico-storm-bond-2015.json";
import cancelled from "../../../../fixtures/markets/gdp-q3-2025.json";
import stellarDemand from "../../../../fixtures/markets/stellar-demand.json";
import { REPO_URL } from "../config";
import { GDP, PATRICIA, firstOut, release, stormDoc, type Deployment } from "../data";
import { POLYMARKET, STELLAR_DEBT } from "../demand";
import { STORM } from "../figures";
import { day, oneLine, scaled } from "../format";
import { askLink, onMore } from "../links";
import { askablePeriods } from "../question";
import { Ext, Section, Stamp } from "./ui";

const EVIDENCE = `${REPO_URL}/blob/main/docs/EVIDENCE.md`;
const RULES = `${EVIDENCE}#market-terms-already-say-that-later-revisions-dont-count`;
const BUILDERS = `${EVIDENCE}#who-builds-markets-on-stellar-and-what-chainlinks-feeds-give-them`;

interface Side {
  name: string;
  figure: string;
  /** What that figure meant for the money. */
  so: string;
}

interface Case {
  who: string;
  size: ReactNode;
  question: string;
  /** The figure that came first or was wrong, in red, and the other one, in blue. */
  sides: readonly [Side, Side];
  text: string;
  /** What the same choice looks like on First Print. */
  rule: ReactNode;
  links: ReactNode;
}

/**
 * One case for each of two kinds of contract that pay on official figures, from the documents in
 * fixtures/ (`pnpm fetch:evidence`).
 */
function cases(deployments: readonly Deployment[]): Case[] {
  const { kalshi } = cancelled;
  const first = release(20253, "INITIAL")!.extraction;
  const bulletin = stormDoc(PATRICIA, "UPDATE")!;
  const report = stormDoc(PATRICIA, "REPORT")!;
  return [
    {
      who: "Prediction markets",
      size: (
        <>
          {POLYMARKET.volume} traded on Polymarket in a year under{" "}
          <Ext href={RULES}>rules that say if a later correction counts</Ext>
        </>
      ),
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
      text: `The estimate its rule named was cancelled by the Bureau of Economic Analysis (BEA). The market settled at ${kalshi.settled_on}% anyway, the same as BEA’s number for the quarter before.`,
      rule: "a market on the cancelled estimate refunds everyone, and one on the first figure BEA published pays YES. We replayed both on testnet.",
      links: <a href={onMore("#evidence")}>Day by day, with the replay</a>,
    },
    {
      who: "Storm insurance and aid",
      size: (
        <>
          Over ${bond.market.usd_billions} billion of{" "}
          <Ext href={bond.market.source_url}>catastrophe bonds outstanding</Ext>
        </>
      ),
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
      text: "The lower the pressure, the stronger the storm. The bond’s terms named the final report. Both figures are on the live oracle, as attested-only: no government hash backs them.",
      rule: "a contract can wait for the final report, as the bond did, or pay half on each number, as our storm aid does.",
      links: (
        <>
          <a href={onMore("#aid")}>Send storm aid on testnet</a>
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
          The Stellar Development Foundation{" "}
          <Ext href={postings.source_url}>quoted uses for government data on-chain</Ext>: “real-time
          prediction markets for macroeconomic developments” and “tokenized government bonds” are
          among them.
        </p>
      </div>
      <div>
        <p className="case-figure">{builders.accounts}</p>
        <p>
          GitHub accounts <Ext href={BUILDERS}>have a repository</Ext> for a prediction market on
          Stellar. Chainlink’s feeds there <Ext href={feeds.source_url}>cover “nine assets”</Ext>,
          all priced in dollars.
        </p>
      </div>
      <div>
        <p className="case-figure">{relief.accounts}</p>
        <p>
          have one for crop or weather insurance or for disaster aid. We know of none that uses
          First Print yet.
        </p>
      </div>
      <div>
        <p className="case-figure">{STELLAR_DEBT}</p>
        <p>
          of government debt had tokens there at the end of {debt.quarter}, by{" "}
          <Ext href={debt.source_url}>Blockworks’ count</Ext>. Two{" "}
          <a href={onMore("#note")}>test notes</a> of ours pay by the estimate they name.
        </p>
      </div>
    </div>
  );
}

/** Who has the problem, and two real cases. Stories.tsx has more, and the longer versions. */
export function Cases({ deployments }: { deployments: readonly Deployment[] }) {
  return (
    <Section
      id="cases"
      tint
      title="Who needs this"
      say={
        <>
          Anyone who builds a bet, an insurance, aid or a bond that pays on an official number.
          Agencies correct those numbers, so the contract has to say which one counts.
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
