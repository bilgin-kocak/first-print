/**
 * The opening: one question about one quarter, the two official estimates that answer it
 * differently, and a contract that pays on both at the visitor's click.
 */
import { useRef, useState } from "react";
import cancelled from "../../../../fixtures/markets/gdp-q3-2025.json";
import hedge from "../../../../fixtures/third-party/stellar-hedge/source.json";
import { aidChain, type AidChain } from "../aid-chain";
import { STAKE, newBetRun, runBothWays, type BetRun, type BetStep } from "../both-ways";
import { REPO_URL, commerceTx, explorer } from "../config";
import { GDP, release, type Deployment } from "../data";
import { POLYMARKET } from "../demand";
import { day, labelName, periodName, scaled, xlm } from "../format";
import { GROWTH_BET, QUESTION, THRESHOLD, headline } from "../headline";
import { onMore } from "../links";
import { CMP_WORDS } from "../question";
import { growth, jobs } from "../revised-answers";
import { finished } from "../run";
import { LiveBet } from "./LiveBet";
import { ReadBack, RunStatus, RunSteps, follow } from "./RunSteps";
import { Button, Ext, Stamp } from "./ui";
import { Watch } from "./Watch";

const money = `${xlm(STAKE)}\u00a0XLM`;
const TITLES: Record<BetStep, string> = {
  accounts: "Make two test accounts",
  open: `Put ${money} on each estimate`,
  pay: "One call asks for both and pays",
};

/** The answers on US jobs and growth that a later estimate followed, and those that it changed. */
const FOLLOWED = jobs.followed.questions + growth.followed.questions;
const CHANGED = jobs.changed.questions + growth.changed.questions;

/** What was traded on Kalshi's questions about a quarter whose first estimate was cancelled. */
const TRADED = `${(Number(cancelled.kalshi.volume_contracts) / 1e6).toFixed(1)} million`;
const FIRST_FIGURE = release(20253, "INITIAL")!.extraction;

/**
 * The first estimate is what the FirstPrint rule picks, so the page calls it by that name from the
 * start.
 */
const nameOf = (label: string) => (label === "ADV" ? "First print" : labelName(label));

/** The same question in another author's market, which settled it on both estimates too. */
function OtherMarket({ demo }: { demo: Deployment | undefined }) {
  const settled = (version: string, status: string) =>
    demo?.hedge?.markets.find(
      (m) => m.asset === `${QUESTION.period}_${version}` && m.resolve?.status === status,
    )?.resolve?.tx;
  const no = settled("FIRST_PRINT", "ResolvedNo");
  const yes = settled("SECOND", "ResolvedYes");
  if (!no || !yes) return null;
  const { tx } = explorer(demo);
  return (
    <p className="other-market">
      <strong>It works with markets that already exist.</strong> Our copy of {hedge.project},
      another author’s market on Stellar, settled this question{" "}
      <Ext href={tx(no)}>NO on the first print</Ext> and{" "}
      <Ext href={tx(yes)}>YES on the second estimate</Ext>, without a changed line of its code.{" "}
      <a href={onMore("#outside")}>See both markets</a>
    </p>
  );
}

export function Hero({
  deployments,
  chainFor = aidChain,
}: {
  deployments: readonly Deployment[];
  /** Tests pass a contract in memory. */
  chainFor?: (d: Deployment) => AidChain;
}) {
  const [run, setRun] = useState<BetRun>();
  /** What the run talks to, kept to read its payment back. */
  const [chain, setChain] = useState<AidChain>();
  const actions = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [deployment] = deployments;
  const demo = deployments.find((d) => d.kind === "demo");
  const busy = run !== undefined && !finished(run);
  const paid = run?.steps.at(-1)?.txs.at(-1);
  // The contract asks the one that wants GitHub's signature, not the oracle itself.
  const source = deployment?.contracts.aid && deployment.contracts.witness?.id;
  const accounts: Array<[string, string | undefined]> = [
    ["the house", run?.house],
    ["the bettor", run?.bettor],
  ];

  function settle() {
    setRun(newBetRun());
    follow(actions.current, stage.current);
    const c = chainFor(deployment!);
    setChain(c);
    void runBothWays(c, source!, GROWTH_BET, setRun);
  }

  return (
    <section className="hero wrap" id="bet" aria-labelledby="hero-h">
      <h1 id="hero-h">
        When reality gets revised, which version should your smart contract believe?
      </h1>
      <div className="hero-say">
        <p>
          Prediction markets pay on official numbers, and those get corrected after the money has
          moved. First Print keeps every version on Stellar, so a contract names the one it pays on
          before anyone bets. The US Commerce Department already posts hashes of its GDP reports on
          Stellar, but a contract can’t read them. First Print checks each report against its hash.
        </p>
        <div ref={actions}>
          <p className="actions">
            {source && (
              <Button off={busy} onClick={settle}>
                {busy ? "Settling…" : run ? "Settle it again" : "Settle it both ways"}
              </Button>
            )}
            <Watch />
          </p>
          <RunStatus
            run={run}
            titles={TITLES}
            result={
              run?.seconds !== undefined && (
                <p>
                  <strong>
                    Same question, same contract: nothing on the first print and {money} on the
                    second estimate, {run.seconds} seconds after your click.
                  </strong>{" "}
                  {paid && chain && <ReadBack tx={paid.hash} chain={chain} names={accounts} />}
                  {paid && <Ext href={explorer(deployment).tx(paid.hash)}>See the payment</Ext>}
                  {paid && ", or "}
                  <a href="#keys">{paid ? "try" : "Try"} to rob the oracle</a>
                </p>
              )
            }
          >
            <p>
              Settling takes about 15 seconds on Stellar testnet. It’s test money, and you don’t
              need a wallet. <a href="#keys">Try to cheat it</a>
            </p>
          </RunStatus>
        </div>
      </div>

      {deployment && <LiveBet deployment={deployment} />}

      <div
        className="fork"
        role="group"
        aria-label="One question, two official answers"
        ref={stage}
      >
        <p className="fork-question">
          Was {periodName(QUESTION.period)} real GDP growth {CMP_WORDS[QUESTION.cmp]} {THRESHOLD}?
        </p>
        <p className="fork-why">
          The US government published both figures, and both are official. The rule a contract named
          decides who gets paid.
        </p>
        <div className="prints">
          <p className="prints-line" aria-hidden="true">
            <span>{THRESHOLD}</span>
          </p>
          {headline(demo).map((s, i) => {
            const decided = run?.decided?.[i];
            return (
              <div key={s.label} className="print">
                <p className="print-name">
                  {nameOf(s.label)} <span>{day(s.doc.extraction.released_at!)}</span>
                </p>
                <p className="print-value">{s.value}%</p>
                <p className="print-pays">
                  <Stamp is={s.outcome} />
                  {decided && <strong>Paid {decided === "Paid" ? money : "nothing"}</strong>}
                </p>
                <p className="quiet links">
                  <Ext href={s.doc.posting ? commerceTx(s.doc.posting.tx_hash) : undefined}>
                    Government hash
                  </Ext>
                  {s.settleTx && (
                    <Ext href={explorer(demo).tx(s.settleTx)}>Test market settled {s.outcome}</Ext>
                  )}
                </p>
              </div>
            );
          })}
        </div>
        {run && (
          <RunSteps
            steps={run.steps}
            titles={TITLES}
            accounts={accounts}
            ex={explorer(deployment)}
          />
        )}
      </div>
      <OtherMarket demo={demo} />

      <h2 className="stakes-title">Prediction markets need it first</h2>
      <ul className="stakes">
        <li>
          <strong>
            {CHANGED} of {FOLLOWED}
          </strong>{" "}
          times, a later estimate of US jobs or growth gave another answer than the one Kalshi had
          paid by its rules. <a href="#often">See when, and buy cover</a>
        </li>
        <li>
          <strong>{POLYMARKET.volume}</strong> is the volume that Polymarket shows for events of the
          past year whose rules <a href={onMore("#rules")}>say if a later correction counts</a>.
          They pay out on chain.
        </li>
        <li>
          <strong>{TRADED}</strong> contracts were traded on Kalshi on growth in Q3 2025. The
          estimate that its rule named was cancelled, and it settled at{" "}
          {cancelled.kalshi.settled_on}% anyway. The first official figure was{" "}
          {scaled(FIRST_FIGURE.value!, GDP.scale)}%.{" "}
          <a href={onMore("#evidence")}>Our contract refunds everyone</a>
        </li>
      </ul>
      <div className="hero-also">
        <p>
          <strong>Why not a price feed?</strong> It gives the latest value and doesn’t say which
          estimate that is. <a href={onMore("#feed")}>Every answer of Chainlink’s US GDP feed</a>
        </p>
        <p>
          <strong>Tested on every change:</strong> more than 2,200 tests, which run every line of
          the contracts. <Ext href={`${REPO_URL}/actions/workflows/ci.yml`}>See the runs</Ext>, or{" "}
          <a href="#records">what it can’t do yet</a>.
        </p>
        <p>
          <strong>Check it yourself,</strong> <a href="#timeline">in your browser</a> or with one
          command: <code>pnpm fp verify 2026-11-25</code> compares BEA’s report with the
          government’s hash and our live oracle.
        </p>
      </div>
    </section>
  );
}
