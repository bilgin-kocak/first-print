import { useEffect, useMemo, useState, type CSSProperties } from "react";
import type { Policy, Resolution } from "@first-print/bindings/oracle";
import { readResolution } from "../chain";
import { explorer } from "../config";
import { LABEL_NAMES, type Deployment } from "../data";
import { FIGURES, GDP_GROWTH, INFLATION, JOBS, STORM, type Figure } from "../figures";
import {
  CMP_WORDS,
  askablePeriods,
  endOfDay,
  holds,
  knownValues,
  policyCode,
  resolutionCode,
  verdict,
  type Cmp,
  type KnownValue,
  type Verdict,
} from "../question";
import { OpenMarket } from "./OpenMarket";
import { Ext, Stamp, day as dayName, utc, type Answer as StampKind } from "./ui";

type Answer = { state: "loading" } | { state: "ok"; resolution: Resolution } | { state: "error"; error: string };

const LOADING: Answer = { state: "loading" };
/** Width of the slider's handle in px, as in styles.css. Its centre never reaches the ends of the track. */
const THUMB = 28;

const EXAMPLES: ReadonlyArray<{ figure: Figure; period: number; cmp: Cmp; threshold: number }> = [
  { figure: GDP_GROWTH, period: 20263, cmp: "Gt", threshold: 40 },
  { figure: GDP_GROWTH, period: 20261, cmp: "Gte", threshold: 20 },
  { figure: INFLATION, period: 20262, cmp: "Gt", threshold: 50 },
  { figure: JOBS, period: 202506, cmp: "Gt", threshold: 0 },
  { figure: STORM, period: 2015220, cmp: "Gt", threshold: 920 },
];

const isoDay = (seconds: number) => new Date(seconds * 1000).toISOString().slice(0, 10);

/** A day on which the first estimate was out and the second wasn't, so "as of" has something to say. */
function defaultDay(known: readonly KnownValue[]): string {
  const [first, second] = known;
  if (!first) return isoDay(0);
  return isoDay(second ? (first.releasedAt + second.releasedAt) / 2 : first.releasedAt);
}

function explain(figure: Figure, v: Verdict, r: Resolution): string {
  if (r.tag === "Ready") return `${LABEL_NAMES[r.values[1]] ?? r.values[1]}, ${figure.value(r.values[0])}`;
  return v === "VOID" ? "This version was cancelled" : "No final version yet";
}

function summary(states: ReadonlyArray<Answer["state"]>, outcomes: number): string {
  if (outcomes > 1) return "Same question, opposite outcomes. Only the rule differs.";
  if (states.includes("loading")) return "Asking the oracle…";
  if (states.includes("error")) return "Some answers couldn’t be read from the oracle. Reload the page to ask again.";
  if (outcomes === 1) return "Every final version gives the same outcome at this threshold. Move the slider between two of them to split it.";
  return "Nothing is final for this period yet.";
}

/**
 * Heights for the labels of marks at these fractions of the scale, in ascending order. Labels of neighbours would
 * overlap, so they stand like flags, each starting at its own stem and lower than the one before it: no stem crosses a
 * label. A phone needs that sooner than a wide screen.
 */
export function flags(at: readonly number[]): { spacing: "" | "close" | "crowded"; tiers: number[] } {
  const gaps = at.slice(1).map((x, i) => x - at[i]!);
  const nearest = Math.min(1, ...gaps);
  const tiers = at.map(() => 0);
  for (let i = gaps.length - 1; i >= 0; i--) if (gaps[i]! < 0.45) tiers[i] = tiers[i + 1]! + 1;
  return { spacing: nearest < 0.3 ? "crowded" : nearest < 0.45 ? "close" : "", tiers };
}

/** The versions of one period on a line, with the threshold as the handle that splits it into NO and YES. */
function Scale({
  figure,
  known,
  threshold,
  cmp,
  onChange,
}: {
  figure: Figure;
  known: readonly KnownValue[];
  threshold: number;
  cmp: Cmp;
  onChange: (t: number) => void;
}) {
  const values = known.map((k) => k.value);
  const min = Math.floor((Math.min(...values) - figure.room) / figure.step) * figure.step;
  const max = Math.ceil((Math.max(...values) + figure.room) / figure.step) * figure.step;
  const at = (v: number) => {
    const f = Math.min(1, Math.max(0, (v - min) / (max - min)));
    return `calc(${THUMB / 2}px + (100% - ${THUMB}px) * ${f.toFixed(4)})`;
  };
  const marks = [...new Set(values)].sort((a, b) => a - b);
  const { spacing, tiers } = flags(marks.map((v) => (v - min) / (max - min)));
  return (
    <div className={`scale ${spacing}`} style={{ "--at": at(threshold), "--steps": Math.max(0, ...tiers) } as CSSProperties}>
      <div className="marks" aria-hidden="true">
        {marks.map((v, i) => (
          <span
            key={v}
            className={`mark ${holds(BigInt(v), cmp, BigInt(threshold)) ? "is-yes" : "is-no"}`}
            style={{ left: at(v), "--tier": tiers[i] } as CSSProperties}
          >
            <span className="mark-label">
              {known
                .filter((k) => k.value === v)
                .map((k) => figure.short[k.label] ?? k.label)
                .join(", ")}{" "}
              <strong>{figure.value(v)}</strong>
            </span>
          </span>
        ))}
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={figure.step}
        value={threshold}
        aria-label="Threshold"
        aria-valuetext={`${CMP_WORDS[cmp]} ${figure.threshold(threshold)}`}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <div className="scale-ends" aria-hidden="true">
        <span>Left of the handle: NO</span>
        <span>Right of it: YES</span>
      </div>
    </div>
  );
}

const TITLE = "Change the rule and the answer changes";

export function TryIt({ deployment }: { deployment?: Deployment }) {
  const subjects = useMemo(
    () => (deployment ? FIGURES.map((figure) => ({ figure, periods: askablePeriods(deployment, figure.series) })).filter((s) => s.periods.length > 0) : []),
    [deployment],
  );
  const [chosen, setChosen] = useState<{ figure: Figure; period: number }>(EXAMPLES[0]!);
  const { figure, periods } = subjects.find((s) => s.figure === chosen.figure) ?? subjects[0] ?? { figure: GDP_GROWTH, periods: [] };
  const period = periods.includes(chosen.period) ? chosen.period : (periods[0] ?? 0);
  const [cmp, setCmp] = useState<Cmp>("Gt");
  const [threshold, setThreshold] = useState(EXAMPLES[0]!.threshold);
  const [days, setDays] = useState<Record<number, string>>({});
  const [picked, setPicked] = useState("FirstPrint");
  const [answers, setAnswers] = useState<Record<string, Answer>>({});

  const known = useMemo(() => (deployment ? knownValues(deployment, figure.series, period) : []), [deployment, figure, period]);
  const day = days[period] ?? defaultDay(known);
  const options = useMemo(
    () => [
      { key: "FirstPrint", name: "First print", hint: "The first version, revised or not", policy: { tag: "FirstPrint", values: undefined } as Policy },
      ...figure.series.labels.slice(1).map((l) => ({
        key: l,
        name: LABEL_NAMES[l] ?? l,
        hint: "This version and no other",
        policy: { tag: "Label", values: [l] } as Policy,
      })),
      {
        key: "AsOf",
        name: "As of a date",
        hint: `The latest version out by ${dayName(`${day}T00:00:00Z`)}`,
        policy: { tag: "AsOf", values: [endOfDay(day)] } as Policy,
      },
    ],
    [figure, day],
  );

  const id = (p: Policy) => `${deployment?.file}/${figure.series.id}/${period}/${policyCode(p)}`;

  useEffect(() => {
    if (!deployment || !period) return;
    let live = true;
    for (const { policy } of options) {
      const key = `${deployment.file}/${figure.series.id}/${period}/${policyCode(policy)}`;
      const put = (a: Answer) => live && setAnswers((old) => ({ ...old, [key]: a }));
      readResolution(deployment, figure.series.id, period, policy).then(
        (resolution) => put({ state: "ok", resolution }),
        (e: Error) => put({ state: "error", error: e.message }),
      );
    }
    return () => {
      live = false;
    };
  }, [deployment, figure, period, options]);

  if (!deployment || !period) {
    return (
      <section id="try" className="band tint" aria-labelledby="try-h">
        <div className="wrap">
          <h2 id="try-h">{TITLE}</h2>
          <p>No oracle in this build.</p>
        </div>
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

  function pick(next: Figure, p: number) {
    setChosen({ figure: next, period: p });
    if (next !== figure) setThreshold(next.start);
  }

  function ask(e: (typeof EXAMPLES)[number]) {
    setChosen(e);
    setCmp(e.cmp);
    setThreshold(e.threshold);
  }

  return (
    <section id="try" className="band tint" aria-labelledby="try-h">
      <div className="wrap">
        <div className="say">
          <h2 id="try-h">{TITLE}</h2>
          <p>
            These answers come from the oracle contract on {deployment.network}, through the <code>resolve</code> call a market
            makes when it settles. Pick a figure, move the threshold, and choose which version counts.
          </p>
        </div>

        <div className="ask">
          <div className="ask-top">
            <div className="subjects">
              {subjects.map((s) => (
                <div key={s.figure.series.id} className="subject">
                  <span id={`ask-${s.figure.series.id}`}>{s.figure.name}</span>
                  <div className="segments" role="group" aria-labelledby={`ask-${s.figure.series.id}`}>
                    {s.periods.map((p) => (
                      <button key={p} type="button" aria-pressed={s.figure === figure && p === period} onClick={() => pick(s.figure, p)}>
                        {s.figure.period(p)}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <p className="examples">
              <span>Examples</span>
              {EXAMPLES.filter((e) => subjects.some((s) => s.figure === e.figure && s.periods.includes(e.period))).map((e) => (
                <button key={`${e.figure.series.id}/${e.period}`} type="button" className="as-link" onClick={() => ask(e)}>
                  {e.figure.brief(e.period)} {CMP_WORDS[e.cmp]} {e.figure.threshold(e.threshold)}
                </button>
              ))}
            </p>
          </div>

          <p className="question" data-testid="question">
            {figure.ask(period)}{" "}
            <button type="button" className="swap" title="Switch between above and at least" onClick={() => setCmp(cmp === "Gt" ? "Gte" : "Gt")}>
              {CMP_WORDS[cmp]}
            </button>{" "}
            {figure.threshold(threshold)}?
          </p>
          <Scale figure={figure} known={known} threshold={threshold} cmp={cmp} onChange={setThreshold} />

          <div className="ask-body">
            <div>
              <div role="radiogroup" aria-label="Settlement rule">
                {results.map((r) => (
                  <button key={r.key} type="button" role="radio" aria-checked={r.key === current.key} className="rule" onClick={() => setPicked(r.key)}>
                    <span className="rule-name">{r.name}</span>
                    <span className="rule-hint">{r.hint}</span>
                    <span className="rule-why">
                      {r.a.state === "ok" && r.v
                        ? explain(figure, r.v, r.a.resolution)
                        : r.a.state === "error"
                          ? "Oracle read failed"
                          : "Asking the oracle"}
                    </span>
                    <Stamp is={r.v?.toLowerCase() as StampKind | undefined}>{r.v ?? (r.a.state === "error" ? "?" : "…")}</Stamp>
                  </button>
                ))}
              </div>
              {current.key === "AsOf" && (
                <label className="as-of">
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
              <p className={`split ${decided.size > 1 ? "is-split" : ""}`} role="status">
                {summary(results.map((r) => r.a.state), decided.size)}
              </p>
            </div>

            <div className="call">
              <h3>What the contract asks</h3>
              <code>
                oracle.resolve({figure.series.id}, {period}, {policyCode(current.policy)})
                <span className="call-answer">
                  {current.a.state === "ok" ? resolutionCode(current.a.resolution) : current.a.state === "error" ? `No answer: ${current.a.error}` : "…"}
                </span>
              </code>
              <p>
                {current.a.state === "ok" && current.a.resolution.tag === "Ready"
                  ? `${current.a.resolution.values[0]} means ${figure.value(current.a.resolution.values[0])}. ${figure.by} released it on ${utc(current.a.resolution.values[2])}.`
                  : current.v === "WAIT"
                    ? "A market on this rule keeps waiting. If its deadline passes first, it refunds everyone."
                    : ""}
              </p>
              {figure.note && (
                <p>
                  <strong>{figure.note.lead}</strong> {figure.note.text}
                </p>
              )}
              <p className="links">
                <a href="#build">Use this call in your contract</a>
                <Ext href={explorer(deployment).contract(oracle)}>Oracle contract</Ext>
              </p>
            </div>
          </div>
        </div>

        <OpenMarket
          key={deployment.file}
          deployment={deployment}
          ask={{
            figure,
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
