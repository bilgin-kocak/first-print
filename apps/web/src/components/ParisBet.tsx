/**
 * What the page opens with: one question about one day, the two official numbers that answer it
 * differently, and a contract that pays on both.
 */
import { useRef, useState, type ReactNode } from "react";
import { aidChain, type AidChain } from "../aid-chain";
import { STAKE, newBetRun, runBothWays, type BetRun, type BetStep } from "../both-ways";
import { explorer } from "../config";
import { PARIS, type Deployment } from "../data";
import { day, xlm } from "../format";
import {
  EVENING_DAY,
  LINE,
  ON_ORACLE,
  RECORDED,
  REPORTED,
  celsius,
  type ParisLabel,
} from "../paris";
import { finished } from "../run";
import { Evening } from "./Evening";
import { LiveBet } from "./LiveBet";
import { RunStatus, RunSteps, follow } from "./RunSteps";
import { Button, Ext, Stamp } from "./ui";
import { Watch } from "./Watch";

const TITLES: Record<BetStep, string> = {
  accounts: "Make two test accounts",
  open: `Put ${xlm(STAKE)} XLM on each number`,
  pay: "One call asks for both and pays",
};

/** The two numbers, by the version that a contract names. */
const SIDES: Record<ParisLabel, { doc: typeof REPORTED; by: string; file: string }> = {
  REPORTS: {
    doc: REPORTED,
    by: "By the airport’s reports",
    file: "The 48 reports (their times are in UTC)",
  },
  RECORD: {
    doc: RECORDED,
    by: "By the official record",
    file: "Météo-France’s table (.gz; ROISSY, column TX)",
  },
};

const money = `${xlm(STAKE)}\u00a0XLM`;

/** The end of a run in one sentence. */
export function betResult({ decided, seconds }: BetRun): string | undefined {
  if (!decided || seconds === undefined) return undefined;
  const got = (label: ParisLabel) => (decided[label] === "Paid" ? money : "nothing");
  return `Same day, same question: the bettor got ${got("REPORTS")} on the airport’s reports and ${got("RECORD")} on the official record, ${seconds} seconds after your click.`;
}

/**
 * What the money does if a contract names this version: as the rule has it, and in colour once the
 * contract has paid.
 */
function Side({ label, run }: { label: ParisLabel; run?: BetRun }) {
  const { doc, by, file } = SIDES[label];
  const decided = run?.decided?.[label];
  const pays = decided ? decided === "Paid" : doc.value >= LINE;
  return (
    <li className="way">
      <p className="way-by">{by}</p>
      <p className="way-pays">
        <strong>{celsius(doc.value)}</strong>
        <Stamp is={decided === "Paid" ? (label === "REPORTS" ? "NO" : "YES") : "VOID"}>
          {decided ? "Paid" : "Would pay"} {pays ? money : "nothing"}
        </Stamp>
      </p>
      <p className="quiet links">
        <Ext href={doc.url}>{file}</Ext>
      </p>
    </li>
  );
}

/** The demo. `children` are the words above its button. */
export function ParisBet({
  deployment,
  chainFor = aidChain,
  children,
}: {
  deployment?: Deployment;
  /** Tests pass a contract in memory. */
  chainFor?: (d: Deployment) => AidChain;
  children: ReactNode;
}) {
  const [run, setRun] = useState<BetRun>();
  const actions = useRef<HTMLParagraphElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const busy = run !== undefined && !finished(run);
  const result = run && betResult(run);
  // The contract asks the one that wants GitHub's signature, not the oracle itself.
  const source = deployment?.contracts.aid && deployment.contracts.witness?.id;

  function settle() {
    setRun(newBetRun());
    follow(actions.current, stage.current);
    void runBothWays(chainFor(deployment!), source!, setRun);
  }

  return (
    <div className="demo bet" id="bet">
      <div className="demo-ask">
        {children}
        <p className="actions" ref={actions}>
          {source && (
            <Button off={busy} onClick={settle}>
              {busy ? "Settling…" : run ? "Settle it again" : "Settle a test bet both ways"}
            </Button>
          )}
          <Watch quiet />
        </p>
        <RunStatus
          run={run}
          titles={TITLES}
          result={
            result && (
              <p>
                <strong>{result}</strong> What the record didn’t pay went back to the house.
              </p>
            )
          }
        >
          <p>
            Our own test bet: a house puts {money} on each number, and the bettor wins at{" "}
            {celsius(LINE)} or more. All of First Print runs on Stellar testnet, with test money.
            You don’t need a wallet.
          </p>
        </RunStatus>
      </div>

      <div className="demo-stage" ref={stage}>
        <h2 className="bet-question">
          Did Paris reach {celsius(LINE)} on {day(EVENING_DAY)}?
        </h2>
        <Evening />
        <ul className="ways" aria-label="One question, two answers">
          {PARIS.labels.map((label) => (
            <Side key={label} label={label} run={run} />
          ))}
        </ul>
        <RunSteps
          steps={(run ?? newBetRun()).steps}
          titles={TITLES}
          notes={{
            pay:
              run?.decided &&
              `The explorer shows tenths of a degree: ${REPORTED.value} and ${RECORDED.value}, against a line of ${LINE}.`,
          }}
          accounts={[
            ["the house", run?.house],
            ["the bettor", run?.bettor],
          ]}
          ex={explorer(deployment)}
        />
      </div>

      <div className="demo-trust">
        <p>
          This is a replay: both numbers went onto the oracle on {day(ON_ORACLE)}, and only our keys
          vouch for them there (attested-only). So this contract also wants{" "}
          <a href="#signed">GitHub’s signature</a> that our public code read them in the files.{" "}
          <a href="#keys">Try to rob it</a>
        </p>
        {deployment && <LiveBet deployment={deployment} />}
      </div>
    </div>
  );
}
