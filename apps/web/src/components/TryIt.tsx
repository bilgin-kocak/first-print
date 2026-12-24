import { useEffect, useMemo, useState } from "react";
import type { Policy, Resolution } from "@first-print/bindings/oracle";
import { readResolution } from "../chain";
import { REPO_URL, explorer } from "../config";
import { GDP, LABEL_NAMES, periodName, scaled, type Deployment } from "../data";
import {
  CMP_WORDS,
  askablePeriods,
  endOfDay,
  knownValues,
  policyCode,
  resolutionCode,
  verdict,
  type Cmp,
  type KnownValue,
  type Verdict,
} from "../question";
import { OpenMarket } from "./OpenMarket";
import { Ext, utc } from "./ui";

type Answer = { state: "loading" } | { state: "ok"; resolution: Resolution } | { state: "error"; error: string };

const LOADING: Answer = { state: "loading" };
const THUMB = 22;

const EXAMPLES: ReadonlyArray<{ period: number; cmp: Cmp; threshold: number }> = [
  { period: 20263, cmp: "Gt", threshold: 40 },
  { period: 20261, cmp: "Gte", threshold: 20 },
];

const isoDay = (seconds: number) => new Date(seconds * 1000).toISOString().slice(0, 10);

/** A day on which the first estimate was out and the second wasn't, so "as of" has something to say. */
function defaultDay(known: readonly KnownValue[]): string {
  const [first, second] = known;
  if (!first) return isoDay(0);
  return isoDay(second ? (first.releasedAt + second.releasedAt) / 2 : first.releasedAt);
}

const percent = (v: number | bigint) => `${scaled(BigInt(v), GDP.scale)}%`;

function explain(v: Verdict, r: Resolution): string {
  if (r.tag === "Ready") return `${LABEL_NAMES[r.values[1]] ?? r.values[1]}: ${percent(r.values[0])}`;
  return v === "VOID" ? "This version was cancelled" : "No final version yet";
}

function summary(states: ReadonlyArray<Answer["state"]>, outcomes: number): string {
  if (outcomes > 1) return "Same question, opposite outcomes. Only the rule differs.";
  if (states.includes("loading")) return "Asking the oracle…";
  if (states.includes("error")) return "Some answers couldn't be read from the oracle. Reload the page to ask again.";
  if (outcomes === 1) return "Every final version gives the same outcome at this threshold. Move the slider between two of them to split it.";
  return "Nothing is final for this quarter yet.";
}

function Scale({
  known,
  threshold,
  cmp,
  onChange,
}: {
  known: readonly KnownValue[];
  threshold: number;
  cmp: Cmp;
  onChange: (t: number) => void;
}) {
  const values = known.map((k) => k.value);
  const min = Math.min(...values) - 10;
  const max = Math.max(...values) + 10;
  const at = (v: number) => {
    const f = Math.min(1, Math.max(0, (v - min) / (max - min)));
    return `calc(${THUMB / 2}px + (100% - ${THUMB}px) * ${f})`;
  };
  const marks = [...new Set(values)].sort((a, b) => a - b);
  return (
    <div className="scale">
      <div className="marks" aria-hidden="true">
        {marks.map((v, i) => (
          <span key={v} className={`mark-value tier-${i % 3}`} style={{ left: at(v) }}>
            {known
              .filter((k) => k.value === v)
              .map((k) => k.label)
              .join(", ")}{" "}
            <strong>{percent(v)}</strong>
          </span>
        ))}
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={1}
        value={threshold}
        aria-label="Threshold"
        aria-valuetext={`${CMP_WORDS[cmp]} ${percent(threshold)}`}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <div className="scale-ends small" aria-hidden="true">
        <span>Left of the slider: NO</span>
        <span>Right of the slider: YES</span>
      </div>
    </div>
  );
}

export function TryIt({ deployment }: { deployment?: Deployment }) {
  const periods = useMemo(() => (deployment ? askablePeriods(deployment) : []), [deployment]);
  const [chosen, setChosen] = useState(EXAMPLES[0]!.period);
  const period = periods.includes(chosen) ? chosen : (periods[0] ?? 0);
  const [cmp, setCmp] = useState<Cmp>("Gt");
  const [threshold, setThreshold] = useState(EXAMPLES[0]!.threshold);
  const [days, setDays] = useState<Record<number, string>>({});
  const [picked, setPicked] = useState("FirstPrint");
  const [answers, setAnswers] = useState<Record<string, Answer>>({});

  const known = useMemo(() => (deployment ? knownValues(deployment, period) : []), [deployment, period]);
  const day = days[period] ?? defaultDay(known);
  const options = useMemo(
    () => [
      { key: "FirstPrint", name: "First print", hint: "The first estimate, whatever comes later", policy: { tag: "FirstPrint", values: undefined } as Policy },
      ...GDP.labels.slice(1).map((l) => ({
        key: l,
        name: LABEL_NAMES[l] ?? l,
        hint: "Only this estimate, by name",
        policy: { tag: "Label", values: [l] } as Policy,
      })),
      { key: "AsOf", name: "As of a date", hint: <>The latest version out by <span className="nowrap">{day}</span></>, policy: { tag: "AsOf", values: [endOfDay(day)] } as Policy },
    ],
    [day],
  );

  const id = (p: Policy) => `${deployment?.file}/${period}/${policyCode(p)}`;

  useEffect(() => {
    if (!deployment || !period) return;
    let live = true;
    for (const { policy } of options) {
      const key = `${deployment.file}/${period}/${policyCode(policy)}`;
      const put = (a: Answer) => live && setAnswers((old) => ({ ...old, [key]: a }));
      readResolution(deployment, GDP.id, period, policy).then(
        (resolution) => put({ state: "ok", resolution }),
        (e: Error) => put({ state: "error", error: e.message }),
      );
    }
    return () => {
      live = false;
    };
  }, [deployment, period, options]);

  if (!deployment || !period) {
    return (
      <section id="try" aria-labelledby="try-h">
        <h2 id="try-h">Try it: pick the version, see the outcome</h2>
        <p className="muted">No oracle in this build.</p>
      </section>
    );
  }

  const results = options.map((o) => {
    const a = answers[id(o.policy)] ?? LOADING;
    return { ...o, a, v: a.state === "ok" ? verdict(a.resolution, cmp, BigInt(threshold)) : undefined };
  });
  const decided = new Set(results.map((r) => r.v).filter((v) => v === "YES" || v === "NO"));
  const current = results.find((r) => r.key === picked) ?? results[0]!;
  const oracle = deployment.contracts!.oracle!.id;

  function ask(e: (typeof EXAMPLES)[number]) {
    setChosen(e.period);
    setCmp(e.cmp);
    setThreshold(e.threshold);
  }

  return (
    <section id="try" aria-labelledby="try-h">
      <h2 id="try-h">Try it: pick the version, see the outcome</h2>
      <p className="lede">
        Set a question and a settlement rule. Every answer comes from the oracle contract on {deployment.network}, through
        the same <code>resolve</code> call a market makes when it settles. No wallet needed.
      </p>

      <div className="card ask">
        <div className="ask-row">
          <div className="tabs" role="group" aria-label="Quarter to ask about">
            {periods.map((p) => (
              <button key={p} type="button" aria-pressed={p === period} className={p === period ? "active" : ""} onClick={() => setChosen(p)}>
                {periodName(p)}
              </button>
            ))}
          </div>
          <div className="examples small">
            <span className="muted">Examples:</span>
            {EXAMPLES.filter((e) => periods.includes(e.period)).map((e) => (
              <button key={e.period} type="button" className="link" onClick={() => ask(e)}>
                {periodName(e.period)} {CMP_WORDS[e.cmp]} {percent(e.threshold)}
              </button>
            ))}
          </div>
        </div>

        <p className="question" data-testid="question">
          Was {periodName(period)} real GDP growth{" "}
          <button type="button" className="swap" title="Switch between above and at least" onClick={() => setCmp(cmp === "Gt" ? "Gte" : "Gt")}>
            {CMP_WORDS[cmp]}
          </button>{" "}
          <strong>{percent(threshold)}</strong>?
        </p>
        <Scale known={known} threshold={threshold} cmp={cmp} onChange={setThreshold} />

        <div className="rules" role="radiogroup" aria-label="Settlement rule">
          {results.map((r) => (
            <button
              key={r.key}
              type="button"
              role="radio"
              aria-checked={r.key === current.key}
              className={`rule ${r.v ? `rule-${r.v.toLowerCase()}` : ""}`}
              onClick={() => setPicked(r.key)}
            >
              <span className="rule-name">{r.name}</span>
              <span className="rule-verdict">{r.v ?? (r.a.state === "error" ? "—" : "…")}</span>
              <span className="rule-why small">
                {r.a.state === "ok" && r.v ? explain(r.v, r.a.resolution) : r.a.state === "error" ? "Oracle read failed" : "Asking the oracle"}
              </span>
              <span className="rule-hint small">{r.hint}</span>
            </button>
          ))}
        </div>
        {current.key === "AsOf" && (
          <label className="as-of small">
            As of the end of{" "}
            <input
              type="date"
              value={day}
              onChange={(e) => {
                const v = e.target.value;
                if (v) setDays((old) => ({ ...old, [period]: v }));
              }}
            />{" "}
            (UTC)
          </label>
        )}

        <p className={`split ${decided.size > 1 ? "split-yes" : ""}`} role="status">
          {summary(results.map((r) => r.a.state), decided.size)}
        </p>

        <div className="call">
          <span className="muted small">The contract call behind “{current.name}”</span>
          <code>
            oracle.resolve({GDP.id}, {period}, {policyCode(current.policy)}) →{" "}
            {current.a.state === "ok" ? resolutionCode(current.a.resolution) : current.a.state === "error" ? current.a.error : "…"}
          </code>
          <span className="muted small">
            {current.a.state === "ok" && current.a.resolution.tag === "Ready"
              ? `${current.a.resolution.values[0]} is ${percent(current.a.resolution.values[0])} at scale ${GDP.scale}, released ${utc(current.a.resolution.values[2])}. `
              : current.v === "WAIT"
                ? "A market on this rule keeps waiting. If its deadline passes, it voids and refunds everyone. "
                : ""}
            <Ext href={explorer(deployment).contract(oracle)}>Oracle contract</Ext>{" · "}
            <Ext href={`${REPO_URL}#use-it-in-your-contract`}>Use this call in your contract</Ext>
          </span>
        </div>

        <OpenMarket
          key={deployment.file}
          deployment={deployment}
          ask={{
            period,
            cmp,
            threshold: BigInt(threshold),
            policy: current.policy,
            rule: current.key === "AsOf" ? `As of ${day}` : current.name,
          }}
          expected={current.v}
        />
      </div>
    </section>
  );
}
