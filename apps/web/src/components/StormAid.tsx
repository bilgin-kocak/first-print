/**
 * What the page opens with: a fund that pays ten families after a storm on the first official
 * number, on the final one, or half on each.
 */
import { useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import {
  EACH,
  FAMILIES,
  LINE,
  PLANS,
  daysBetween,
  printsOf,
  reaches,
  share,
  storms,
  type Plan,
  type Print,
  type Storm,
} from "../aid";
import { aidChain, type AidChain, type Coin } from "../aid-chain";
import { explorer } from "../config";
import type { Deployment } from "../data";
import { STORM } from "../figures";
import { day, xlm } from "../format";
import { askLink } from "../links";
import { finished } from "../run";
import { newAidRun, runAid, type AidRun, type AidStep } from "../send-aid";
import { Prints, type Print as Side } from "./Prints";
import { RunSteps } from "./RunSteps";
import { Button, Ext, Icon, Segments, Stamp } from "./ui";
import { Watch } from "./Watch";

const PLAN_NAMES: Record<Plan, string> = {
  first: "First number",
  both: "Both, half each",
  final: "Final number",
};

const money = (amount: bigint, coin: Coin = "USDC") => `${xlm(amount)}\u00a0${coin}`;

/** The rule that the contract gets, in words. */
const RULES: Record<Plan, string> = {
  first: `Ten families get ${money(EACH)} each if the first number is ${LINE} mb or lower. The final one changes nothing.`,
  both: `Ten families get ${money(share("both"))} each if the first number is ${LINE} mb or lower, and ${xlm(share("both"))} more if the final one is too.`,
  final: `Ten families get ${money(EACH)} each if the final number is ${LINE} mb or lower. They wait for it.`,
};

const TITLES: Record<AidStep, string> = {
  accounts: "Make a fund and ten accounts",
  open: "The fund pays into the contract",
  pay: "The contract asks the oracle and pays",
};

/** The end of a run in one or two sentences. */
export function aidResult({ ask, decided, coin, seconds }: AidRun): string | undefined {
  if (!decided || seconds === undefined) return undefined;
  const { storm, plan } = ask;
  const count = (is: "Paid" | "Returned") => printsOf(plan).filter((p) => decided[p] === is).length;
  const each = share(plan) * BigInt(count("Paid"));
  const back = share(plan) * BigInt(count("Returned") * FAMILIES);
  const got = `Each family got ${money(each, coin)}, ${seconds} seconds after your click.`;
  if (!back) return got;
  const last = `The final number is ${storm.final.value} mb`;
  return each
    ? `${got} ${last}, so the other ${money(back, coin)} went back to the fund. Nobody has to return anything.`
    : `${last}, so the ${money(back, coin)} went back to the fund and the families got nothing.`;
}

/** What a figure means for the money: as the rule has it, and later as the contract decided. */
function Means({ ask, print, run }: { ask: AidRun["ask"]; print: Print; run?: AidRun }) {
  const { storm, plan } = ask;
  if (!printsOf(plan).includes(print)) return <Stamp>Not used</Stamp>;
  const decided = run?.decided?.[print];
  const each = money(share(plan), run?.coin);
  if (decided ? decided === "Paid" : reaches(storm, print))
    return (
      <Stamp is={print === "first" ? "NO" : "YES"}>
        {decided ? "Paid" : "Pays"} {each} each
      </Stamp>
    );
  const all = money(share(plan) * BigInt(FAMILIES), run?.coin);
  return <Stamp is="VOID">{decided ? `${all} went back` : "Pays nothing"}</Stamp>;
}

/** Half a house for each of two payments, a whole one for a single payment. */
const HOUSE = {
  whole: "M24 3 45 20v23H30V29H18v14H3V20z",
  first: "M23 4 3 20v23h14V29h6z",
  final: "M25 4 45 20v23H31V29h-6z",
};

/** The families. What they hold comes from the ledger, not from the contract's answer. */
function Families({ plan, run, deployment }: { plan: Plan; run?: AidRun; deployment: Deployment }) {
  const ex = explorer(deployment);
  const look = (print: Print) =>
    ({ Paid: "is-paid", Returned: "is-back", Waiting: "" })[run?.decided?.[print] ?? "Waiting"];
  const holds = (i: number) => {
    const held = run?.holds?.[i];
    if (held !== undefined) return money(held, run?.coin);
    return run?.decided ? "account" : money(0n, run?.coin);
  };
  return (
    <ul className="homes" aria-label="The families’ accounts">
      {Array.from({ length: FAMILIES }, (_, i) => (
        <li key={i} style={{ "--i": i } as CSSProperties}>
          <svg viewBox="0 0 48 45" aria-hidden="true">
            {printsOf(plan).map((p) => (
              <path
                key={p}
                className={`home-${p} ${look(p)}`}
                d={HOUSE[plan === "both" ? p : "whole"]}
              />
            ))}
          </svg>
          <span>{run?.families && <Ext href={ex.account(run.families[i]!)}>{holds(i)}</Ext>}</span>
        </li>
      ))}
    </ul>
  );
}

/** The two official numbers of a storm, and what each one means for the money. */
function Numbers({ ask, run }: { ask: AidRun["ask"]; run?: AidRun }) {
  const { storm } = ask;
  const side = (print: Print, name: string, on: string, links: ReactNode): Side => ({
    name,
    on: day(on),
    value: (
      <>
        {storm[print].value}
        <span className="unit"> mb</span>
      </>
    ),
    stamp: <Means ask={ask} print={print} run={run} />,
    links,
  });
  return (
    <Prints
      question={`How strong was Hurricane ${storm.name} at landfall?`}
      why="Central pressure in millibars: the lower, the stronger."
      line={`${daysBetween(storm.first.released_at, storm.reported)} days`}
      sides={[
        side(
          "first",
          "First number",
          storm.first.released_at,
          <Ext href={storm.first.url}>The bulletin</Ext>,
        ),
        side(
          "final",
          "Final number",
          storm.reported,
          <>
            <Ext href={storm.final.url}>The final report</Ext>
            <a href={askLink(STORM, storm.period)}>Ask the oracle</a>
          </>,
        ),
      ]}
    />
  );
}

/** The demo. `children` are the words above its buttons. */
export function StormAid({
  deployment,
  chainFor = aidChain,
  children,
}: {
  deployment?: Deployment;
  /** Tests pass an aid contract in memory. */
  chainFor?: (d: Deployment) => AidChain;
  children: ReactNode;
}) {
  const all = useMemo(() => storms(deployment), [deployment]);
  const [picked, setPicked] = useState<Storm>();
  const [plan, setPlan] = useState<Plan>("both");
  const [run, setRun] = useState<AidRun>();
  const stage = useRef<HTMLDivElement>(null);
  const storm = picked ?? all[0];
  if (!deployment || !storm)
    return (
      <div className="aid-ask">
        {children}
        <p className="actions">
          <Watch quiet />
        </p>
      </div>
    );
  const ask = { storm, plan };
  const busy = run !== undefined && !finished(run);
  const result = run && aidResult(run);

  /** A result belongs to the choice it was for. */
  function choose(change: () => void) {
    setRun(undefined);
    change();
  }
  function send() {
    setRun(newAidRun(ask));
    stage.current?.scrollIntoView({ block: "nearest" });
    void runAid(chainFor(deployment!), ask, setRun);
  }

  return (
    <div className="aid" id="aid">
      <div className="aid-ask">
        {children}
        <div className="aid-choices">
          <div>
            <p id="aid-storm">Hurricane</p>
            <Segments
              aria-labelledby="aid-storm"
              options={all}
              chosen={storm}
              name={(s) => `${s.name}, ${s.year}`}
              off={busy}
              onChoose={(s) => choose(() => setPicked(s))}
            />
          </div>
          <div>
            <p id="aid-plan">Pay on</p>
            <Segments
              aria-labelledby="aid-plan"
              options={PLANS}
              chosen={plan}
              name={(p) => PLAN_NAMES[p]}
              off={busy}
              onChoose={(p) => choose(() => setPlan(p))}
            />
          </div>
        </div>
        <p className="aid-rule">{RULES[plan]}</p>
        <p className="actions">
          <span className="actions-main">
            {deployment.contracts.aid && (
              <Button off={busy} onClick={send}>
                {busy ? "Sending…" : run ? "Send it again" : "Send storm aid on testnet"}
              </Button>
            )}
            <Watch quiet />
          </span>
          <span className="actions-note">
            Runs on Stellar testnet with test money. You don’t need a wallet.
          </span>
        </p>
        <p className="aid-trust">
          The hurricane center posts no hash of its documents, so our own keys vouch for these two
          numbers: they are attested-only. <a href="#attack">Try to cheat the oracle</a>
        </p>
      </div>

      <div className="aid-stage" ref={stage}>
        <Numbers ask={ask} run={run} />
        <Families plan={plan} run={run} deployment={deployment} />
        <RunSteps
          steps={(run ?? newAidRun(ask)).steps}
          titles={TITLES}
          accounts={[["the fund", run?.fund]]}
          ex={explorer(deployment)}
        />
        <div className="aid-result" role="status">
          {result && (
            <p>
              <strong>{result}</strong>
              {run.fee !== undefined && (
                <> The payment cost {(Number(run.fee) / 1e7).toFixed(3)} XLM in network fees.</>
              )}
            </p>
          )}
          {run?.error && (
            <p>
              <Icon mark="failed" /> The run stopped: {run.error}. Only test money was involved. You
              can send it again.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
