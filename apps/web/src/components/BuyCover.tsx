import { useState } from "react";
import { coverPrice } from "@first-print/core";
import {
  COVER,
  newCoverRun,
  priceBps,
  runCover,
  type CoverAsk,
  type CoverRun,
  type CoverStep,
} from "../buy-cover";
import { explorer } from "../config";
import { coverChain, type CoverChain } from "../cover-chain";
import { changes } from "../covered";
import type { Deployment } from "../data";
import { xlm } from "../format";
import { yesNo } from "../question";
import { finished } from "../run";
import { RunSteps, Slow } from "./RunSteps";
import { Button, Icon, Stamp, useReveal } from "./ui";

const TITLES: Record<CoverStep, string> = {
  accounts: "Make two test accounts",
  open: `One offers ${xlm(COVER)} XLM of cover`,
  buy: "You pay the price",
  settle: "Compare the versions on the oracle",
  pay: "Pay out",
};

/** The end of a run in one sentence. */
export function coverResult({
  ask,
  outcome,
  premium,
  paid,
}: CoverRun): { is: "YES" | "NO" | "VOID"; stamp: string; text: string } | undefined {
  if (!outcome || !paid || premium === undefined) return undefined;
  const { figure, first, later } = ask.report;
  const cost = `${xlm(premium)} XLM`;
  const by = changes(ask.report, ask.question);
  if (outcome === "Changed" && by) {
    const said = yesNo(by.value > ask.question.above);
    return {
      is: "YES",
      stamp: "Answer changed",
      text: `The first figure, ${figure.value(first.value)}, meant ${ask.question.paid}. A later one, ${figure.value(by.value)}, means ${said}. You paid ${cost} and the contract paid you ${xlm(paid.you)}.`,
    };
  }
  if (outcome === "Stood") {
    const figures = later.map((v) => figure.value(v.value)).join(" and ");
    return {
      is: "NO",
      stamp: "Answer stood",
      text: `After ${figures} the answer is still ${ask.question.paid}, so your ${cost} went to the seller.`,
    };
  }
  return {
    is: "VOID",
    stamp: "Refunded",
    text: `The oracle didn’t have every version, so you got your ${xlm(paid.you)} XLM back.`,
  };
}

function CoverCard({ run, deployment }: { run: CoverRun; deployment: Deployment }) {
  const result = coverResult(run);
  const { report, question } = run.ask;
  const card = useReveal(finished(run));
  return (
    <article
      className="run"
      ref={card}
      aria-label={run.id === undefined ? "new cover" : `your cover ${run.id}`}
    >
      <p>
        <strong>
          {report.figure.ask(report.period)} above {report.figure.threshold(question.above)}?
        </strong>{" "}
        Kalshi paid {question.paid}.
      </p>
      <RunSteps
        steps={run.steps}
        titles={TITLES}
        ex={explorer(deployment)}
        accounts={[
          ["you", run.you],
          ["the seller", run.writer],
        ]}
      />
      <div role="status">
        <Slow steps={run.steps} />
        {result && (
          <p className="run-result">
            <Stamp is={result.is}>{result.stamp}</Stamp> <span>{result.text}</span>
          </p>
        )}
        {run.error && (
          <p className="run-result">
            <Icon mark="failed" />{" "}
            <span>
              The run stopped: {run.error}. Only test XLM was involved. You can buy other cover.
            </span>
          </p>
        )}
      </div>
    </article>
  );
}

/** Buys cover on the question above, on testnet. No wallet: the browser makes the accounts. */
export function BuyCover({
  deployment,
  ask,
  chainFor = coverChain,
}: {
  deployment: Deployment;
  ask: CoverAsk;
  /** Tests pass a cover contract in memory. */
  chainFor?: (d: Deployment) => CoverChain;
}) {
  /** Newest first. */
  const [runs, setRuns] = useState<ReadonlyArray<{ id: number; run: CoverRun }>>([]);
  const busy = runs[0] !== undefined && !finished(runs[0].run);
  const onThis = runs.filter(({ run }) => run.ask.question === ask.question);
  if (!deployment.contracts.cover) return null;
  const { bucket } = ask.question;
  const cost = (COVER * priceBps(ask.question)) / 10_000n;

  function buy() {
    const id = runs.length;
    setRuns((old) => [{ id, run: newCoverRun(ask) }, ...old]);
    void runCover(chainFor(deployment), ask, (run) =>
      setRuns((old) => old.map((r) => (r.id === id ? { id, run } : r))),
    );
  }

  return (
    <div id="cover" className="open">
      <div>
        <h3>Cover this answer</h3>
        <p>
          You pay <strong>{xlm(cost)} XLM</strong>, because{" "}
          {bucket.changed
            ? `${coverPrice(bucket)}% of answers this close changed`
            : "it rarely changes"}
          . If a later figure changes this one, a contract pays you{" "}
          <strong>{xlm(COVER)} XLM</strong>. It asks the oracle for each version, which a feed of
          the latest value can’t answer.
        </p>
      </div>
      <div>
        <div className="open-row">
          <Button off={busy} onClick={buy}>
            {busy ? "Buying…" : onThis.length ? "Buy cover again" : "Buy cover on testnet"}
          </Button>
        </div>
        <p className="open-note">
          Test XLM only, worth nothing. You don’t need a wallet. These figures are out already, so
          it settles in about a minute.
        </p>
      </div>
      {onThis.map(({ id, run }) => (
        <CoverCard key={id} run={run} deployment={deployment} />
      ))}
    </div>
  );
}
