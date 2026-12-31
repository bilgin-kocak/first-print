/**
 * The same choice about a temperature: one question about one evening in Paris, the two official
 * numbers that answer it differently, and a contract that pays on both.
 */
import { useRef, useState } from "react";
import { aidChain, type AidChain } from "../aid-chain";
import { STAKE, newBetRun, runBothWays, type BetRun, type BetStep } from "../both-ways";
import { explorer } from "../config";
import type { Deployment } from "../data";
import { day, xlm } from "../format";
import { onMain } from "../links";
import {
  COMPLAINT,
  EVENING_DAY,
  LINE,
  ON_ORACLE,
  PAID_URL,
  PARIS_BET,
  RECORDED,
  REPORTED,
  TRADER,
  celsius,
} from "../paris";
import { finished } from "../run";
import { Evening } from "./Evening";
import { RunStatus, RunSteps, follow } from "./RunSteps";
import { Button, Ext, Section, Stamp } from "./ui";

const TITLES: Record<BetStep, string> = {
  accounts: "Make two test accounts",
  open: `Put ${xlm(STAKE)} XLM on each number`,
  pay: "One call asks for both and pays",
};

/** The two numbers, in the order of the bet's labels. */
const SIDES = [
  {
    doc: REPORTED,
    by: "By the airport’s reports",
    file: "The 48 reports (their times are in UTC)",
  },
  {
    doc: RECORDED,
    by: "By the official record",
    file: "Météo-France’s table (.gz; ROISSY, column TX)",
  },
];

const money = `${xlm(STAKE)}\u00a0XLM`;

/** The end of a run in one sentence. */
export function betResult({ decided, seconds }: BetRun): string | undefined {
  if (!decided || seconds === undefined) return undefined;
  const [reports, record] = decided.map((d) => (d === "Paid" ? money : "nothing"));
  return `Same day, same question: the bettor got ${reports} on the airport’s reports and ${record} on the official record, ${seconds} seconds after your click.`;
}

/**
 * What the money does if a contract names this version: as the rule has it, and in colour once the
 * contract has paid.
 */
function Side({ i, run }: { i: number; run?: BetRun }) {
  const { doc, by, file } = SIDES[i]!;
  const decided = run?.decided?.[i];
  const pays = decided ? decided === "Paid" : doc.value >= LINE;
  return (
    <li className="way">
      <p className="way-by">{by}</p>
      <p className="way-pays">
        <strong>{celsius(doc.value)}</strong>
        <Stamp is={decided === "Paid" ? (i ? "YES" : "NO") : "VOID"}>
          {decided ? "Paid" : "Would pay"} {pays ? money : "nothing"}
        </Stamp>
      </p>
      <p className="quiet links">
        <Ext href={doc.url}>{file}</Ext>
      </p>
    </li>
  );
}

export function ParisBet({
  deployment,
  chainFor = aidChain,
}: {
  deployment?: Deployment;
  /** Tests pass a contract in memory. */
  chainFor?: (d: Deployment) => AidChain;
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
    void runBothWays(chainFor(deployment!), source!, PARIS_BET, setRun);
  }

  return (
    <Section
      id="paris"
      title={
        <>
          The bet paid on {celsius(REPORTED.value)}. The record says {celsius(RECORDED.value)}.
        </>
      }
      say="It isn’t only growth. A temperature has more than one official number too, and a contract has to name the one it pays on."
    >
      <div className="demo bet">
        <div className="demo-ask">
          <p>
            On the evening of April 15, 2026, one report from a Paris airport jumped to 22 °C. Half
            an hour later it was back at 16. <Ext href={PAID_URL}>Polymarket paid on the jump</Ext>,
            as its rules say, and{" "}
            <Ext href={TRADER.url}>
              one trader made {TRADER.profit} with a {TRADER.stake} bet
            </Ext>
            . <Ext href={COMPLAINT.url}>A complaint about possible tampering</Ext> went to the
            police.
          </p>
          <p className="actions" ref={actions}>
            {source && (
              <Button off={busy} onClick={settle}>
                {busy ? "Settling…" : run ? "Settle it again" : "Settle a test bet both ways"}
              </Button>
            )}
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
          <h3 className="bet-question">
            Did Paris reach {celsius(LINE)} on {day(EVENING_DAY)}?
          </h3>
          <Evening />
          <ul className="ways" aria-label="One question, two answers">
            {SIDES.map((s, i) => (
              <Side key={s.by} i={i} run={run} />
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
            This is a replay: both numbers went onto the oracle on {day(ON_ORACLE)}, and only our
            keys vouch for them there (attested-only). So this contract also wants{" "}
            <a href={onMain("#signed")}>GitHub’s signature</a> that our public code read them in the
            files. <a href={onMain("#keys")}>Try to rob it</a>
          </p>
        </div>
      </div>
    </Section>
  );
}
