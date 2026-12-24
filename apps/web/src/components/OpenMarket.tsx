import { useEffect, useState } from "react";
import { explorer } from "../config";
import { GDP, scaled, xlm, type Deployment } from "../data";
import { STAKE, finished, marketChain, marketQuestion, newRun, runMarket, type MarketAsk, type MarketChain, type Run, type Step, type StepId } from "../open-market";
import type { Verdict } from "../question";
import { Badge, Ext } from "./ui";

const TITLES: Record<StepId, string> = {
  accounts: "Make two temporary test accounts",
  create: "Open the market with the rule fixed",
  bets: `Bet ${xlm(STAKE)} test XLM on each side`,
  settle: "Close betting, then let the contract ask the oracle",
  pay: "Pay out",
};
const MARKS: Record<Step["state"], string> = { todo: "○", doing: "◌", done: "✅", failed: "❌" };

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
export function resultText(r: Run): { badge: string; tone: "good" | "bad" | "warn"; text: string } | undefined {
  if (!r.market || !r.paid) return undefined;
  const { state, answer } = r.market;
  const got = xlm(r.paid.you);
  if (state.tag === "Void") {
    return {
      badge: "VOID",
      tone: "warn",
      text: `The oracle had no final value for this rule by the deadline, so nobody lost: you got your ${got} XLM back, and so did the other side.`,
    };
  }
  if (state.tag !== "Resolved") return undefined;
  const side = state.values[0].tag;
  const ready = answer.tag === "Answered" && answer.values[0].tag === "Ready" ? answer.values[0].values : undefined;
  const why = ready ? `The oracle answered ${ready[1]} ${scaled(ready[0], GDP.scale)}%. ` : "";
  return {
    badge: side.toUpperCase(),
    tone: side === "Yes" ? "good" : "bad",
    text:
      side === r.ask.side
        ? `${why}You won: you staked ${xlm(STAKE)} XLM and the contract paid you ${got}.`
        : `${why}You lost your ${xlm(STAKE)} XLM: the contract paid the other side ${xlm(r.paid.other)}.`,
  };
}

function RunCard({ run, deployment }: { run: Run; deployment: Deployment }) {
  const ex = explorer(deployment);
  const now = useTick(!finished(run));
  const left = run.closesAtMs === undefined ? 0 : Math.ceil((run.closesAtMs - now) / 1000);
  const result = resultText(run);
  return (
    <article className="run" aria-label={run.marketId === undefined ? "new market" : `your market ${run.marketId}`}>
      <p className="run-title">
        <strong>{run.question}</strong> <Badge tone="info">{run.ask.rule}</Badge>{" "}
        <span className="muted small">you bet {run.ask.side.toUpperCase()}</span>
      </p>
      <ol className="run-steps">
        {run.steps.map((s) => (
          <li key={s.id} className={`step-${s.state}`}>
            <span className="mark" aria-hidden="true">
              {MARKS[s.state]}
            </span>
            <span>
              {TITLES[s.id]}
              {s.id === "settle" && s.state === "doing" && (
                <span className="muted">{left > 0 ? ` (betting closes in ${left} s)` : " (asking the contract)"}</span>
              )}
              {s.id === "accounts" && run.you && run.other && (
                <span className="small">
                  {" "}
                  <Ext href={ex.account(run.you)}>you</Ext> · <Ext href={ex.account(run.other)}>other account</Ext>
                </span>
              )}
              {s.id === "create" && s.txs.some((t) => t.label.startsWith("try")) && (
                <span className="muted small"> (another market opened at the same moment, so it tried again)</span>
              )}
              {s.txs.map((t) => (
                <span key={t.hash} className="small">
                  {" "}
                  <Ext href={ex.tx(t.hash)}>{t.label}</Ext>
                </span>
              ))}
            </span>
          </li>
        ))}
      </ol>
      <div role="status">
        {result && (
          <p className="run-result">
            <Badge tone={result.tone}>Settled {result.badge}</Badge> {result.text}
          </p>
        )}
        {run.error && (
          <p className="bad">
            The run stopped: {run.error}. Only test XLM was involved. You can open another market.
          </p>
        )}
      </div>
    </article>
  );
}

/** Turns the question above into a real testnet market. No wallet: the browser makes the accounts. */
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
  const [side, setSide] = useState<MarketAsk["side"]>("Yes");
  const [runs, setRuns] = useState<Run[]>([]);
  const busy = runs[0] !== undefined && !finished(runs[0]);
  if (!deployment.contracts?.market) return null;

  function open() {
    const full: MarketAsk = { ...ask, side };
    setRuns((old) => [newRun(full), ...old]);
    void runMarket(chainFor(deployment), full, (r) => setRuns((old) => [r, ...old.slice(1)]));
  }

  return (
    <div id="open" className="open">
      <h3>Open this market for real, on {deployment.network}</h3>
      <p className="muted">
        “{marketQuestion(ask)}” with the rule <strong>{ask.rule}</strong>. Your browser makes two test accounts, opens the
        market, bets both sides, and lets the contract settle and pay. It takes about a minute, and every step links to its
        transaction.
      </p>
      <div className="open-row">
        <span id="side-label">Your side</span>
        <div className="picker" role="radiogroup" aria-labelledby="side-label">
          {(["Yes", "No"] as const).map((s) => (
            <button key={s} type="button" role="radio" aria-checked={side === s} disabled={busy} onClick={() => setSide(s)}>
              {s.toUpperCase()}
            </button>
          ))}
        </div>
        <button type="button" className="primary" disabled={busy} onClick={open}>
          {busy ? "Market running…" : runs.length ? "Open another market" : "Open the market"}
        </button>
      </div>
      {expected === "WAIT" && !busy && (
        <p className="warn small">This rule has no final value yet, so the market should void and refund both sides.</p>
      )}
      <p className="muted small">
        Test XLM only, worth nothing. The keys never leave this tab and are gone when you close it.
      </p>
      {runs.map((r, i) => (
        <RunCard key={runs.length - i} run={r} deployment={deployment} />
      ))}
    </div>
  );
}
