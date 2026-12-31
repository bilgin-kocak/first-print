import { useEffect, useState } from "react";
import { explorer } from "../config";
import type { Deployment } from "../data";
import { xlm } from "../format";
import { marketChain, type MarketChain } from "../market-chain";
import {
  STAKE,
  marketQuestion,
  newRun,
  runMarket,
  type MarketAsk,
  type Run,
  type StepId,
} from "../open-market";
import { finished } from "../run";
import { settledOn, verdictOf, yesNo, type Verdict } from "../question";
import { RunSteps, Slow } from "./RunSteps";
import { Button, Icon, Segments, Stamp, useReveal } from "./ui";

const SIDES = ["Yes", "No"] as const satisfies ReadonlyArray<MarketAsk["side"]>;

const TITLES: Record<StepId, string> = {
  accounts: "Make two test accounts",
  create: "Open the market and fix the rule",
  bets: `Bet ${xlm(STAKE)} test XLM on each side`,
  settle: "Close betting and ask the oracle",
  pay: "Pay out",
};
function useTick(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

/** The end of a run in one sentence, from what the contract stored and paid. */
export function resultText(r: Run): { is: Verdict; text: string } | undefined {
  if (!r.market || !r.paid) return undefined;
  const is = verdictOf(r.market);
  const got = xlm(r.paid.you);
  if (is === "WAIT") return undefined;
  if (is === "VOID") {
    return {
      is,
      text: `The oracle had no final value for this rule by the deadline, so nobody lost: you got your ${got} XLM back, and so did the other side.`,
    };
  }
  const [value, label] = settledOn(r.market) ?? [];
  const why =
    value === undefined ? "" : `The oracle answered ${label} ${r.ask.figure.value(value)}. `;
  return {
    is,
    text:
      is === yesNo(r.ask.side === "Yes")
        ? `${why}You won: you staked ${xlm(STAKE)} XLM and the contract paid you ${got}.`
        : `${why}You lost your ${xlm(STAKE)} XLM: the contract paid the other side ${xlm(r.paid.other)}.`,
  };
}

function RunCard({ run, deployment }: { run: Run; deployment: Deployment }) {
  const ex = explorer(deployment);
  const now = useTick(!finished(run));
  const left = run.closesAtMs === undefined ? 0 : Math.ceil((run.closesAtMs - now) / 1000);
  const result = resultText(run);
  const settling = run.steps.some((s) => s.id === "settle" && s.state === "doing");
  const card = useReveal(finished(run));
  return (
    <article
      className="run"
      ref={card}
      aria-label={run.marketId === undefined ? "new market" : `your market ${run.marketId}`}
    >
      <p>
        <strong>{run.question}</strong> Rule: {run.ask.rule}. You bet {run.ask.side.toUpperCase()}.
      </p>
      <RunSteps
        steps={run.steps}
        titles={TITLES}
        ex={ex}
        accounts={[
          ["you", run.you],
          ["other account", run.other],
        ]}
        notes={{
          create:
            run.late !== undefined &&
            `Testnet was slow: market #${run.late} closed before both bets were in. The next one has twice the time.`,
          settle: settling && (left > 0 ? `Betting closes in ${left} s` : "Asking the contract"),
        }}
      />
      <div role="status">
        {!(settling && left > 0) && <Slow steps={run.steps} />}
        {result && (
          <p className="run-result">
            <Stamp is={result.is}>Settled {result.is}</Stamp> <span>{result.text}</span>
          </p>
        )}
        {run.error && (
          <p className="run-result">
            <Icon mark="failed" />{" "}
            <span>
              The run stopped: {run.error}. Only test XLM was involved. You can open another market.
            </span>
          </p>
        )}
      </div>
    </article>
  );
}

/**
 * Turns the question above into a real testnet market. No wallet: the browser makes the accounts.
 */
export function OpenMarket({
  deployment,
  ask,
  expected,
  chainFor = marketChain,
}: {
  deployment: Deployment;
  ask: Omit<MarketAsk, "side">;
  expected?: Verdict;
  /** Tests pass a market contract in memory. */
  chainFor?: (d: Deployment) => MarketChain;
}) {
  const [picked, setPicked] = useState<MarketAsk["side"]>();
  // The figure is out already, so the visitor starts on the side that wins.
  const side = picked ?? (expected === "NO" ? "No" : "Yes");
  /** Newest first. */
  const [runs, setRuns] = useState<ReadonlyArray<{ id: number; run: Run }>>([]);
  const busy = runs[0] !== undefined && !finished(runs[0].run);
  if (!deployment.contracts.market) return null;

  function open() {
    const full: MarketAsk = { ...ask, side };
    const id = runs.length;
    setRuns((old) => [{ id, run: newRun(full) }, ...old]);
    // A run that has stopped can still report a transaction that lands late.
    void runMarket(chainFor(deployment), full, (run) =>
      setRuns((old) => old.map((r) => (r.id === id ? { id, run } : r))),
    );
  }

  return (
    <div id="open" className="open">
      <div>
        <h3>Open this market on testnet</h3>
        <p>
          “{marketQuestion(ask)}” on the rule <strong>{ask.rule}</strong>. A second test account
          takes the other side, then the contract settles and pays. It takes about a minute, and you
          don’t need a wallet.
        </p>
      </div>
      <div>
        <div className="open-row">
          <span id="side-label">Your side</span>
          <Segments
            aria-labelledby="side-label"
            options={SIDES}
            chosen={side}
            name={(s) => s.toUpperCase()}
            look={(s) => `side-${s.toLowerCase()}`}
            off={busy}
            onChoose={setPicked}
          />
          <Button off={busy} onClick={open}>
            {busy ? "Market running…" : runs.length ? "Open another market" : "Open the market"}
          </Button>
        </div>
        <p className="open-note">
          {expected === "WAIT" && !busy
            ? "This rule has no final value yet, so the market should void and refund both sides."
            : "Test XLM only, worth nothing. The keys stay in this tab and are gone when you close it."}
        </p>
      </div>
      {runs.map(({ id, run }) => (
        <RunCard key={id} run={run} deployment={deployment} />
      ))}
    </div>
  );
}
