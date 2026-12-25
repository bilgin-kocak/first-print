import { useMemo, useState, type CSSProperties } from "react";
import type { Policy, Resolution } from "@first-print/bindings/oracle";
import { policyText } from "@first-print/chain/records";
import { readResolution } from "../chain";
import { explorer } from "../config";
import type { Deployment } from "../data";
import { FIGURES, GDP_GROWTH, type Figure } from "../figures";
import { LABEL_NAMES, day as dayName, oneLine, until, utc } from "../format";
import type { Asked } from "../links";
import {
  CMP_WORDS,
  HEADLINE,
  askablePeriods,
  endOfDay,
  holds,
  knownValues,
  opening,
  resolutionCode,
  verdict,
  type Cmp,
  type KnownValue,
} from "../question";
import { useReadings, type Reading } from "../readings";
import { OpenMarket } from "./OpenMarket";
import { Ext, Section, Segments, Stamp } from "./ui";

type Answer = Reading<Resolution>;

interface Rule {
  key: string;
  name: string;
  hint: string;
  policy: Policy;
}

/**
 * Width of the slider's handle in px, as in styles/try-it.css. Its centre never reaches the ends of
 * the track.
 */
const THUMB = 28;

/** Whether a period has versions to choose between. */
const disagree = (d: Deployment, figure: Figure, period: number) =>
  new Set(knownValues(d, figure.series, period).map((k) => k.value)).size > 1;

const isoDay = (seconds: number) => new Date(seconds * 1000).toISOString().slice(0, 10);

/**
 * A day on which the first estimate was out and the second wasn't, so "as of" has something to say.
 */
function defaultDay(known: readonly KnownValue[]): string {
  const [first, second] = known;
  if (!first) return isoDay(0);
  return isoDay(second ? (first.releasedAt + second.releasedAt) / 2 : first.releasedAt);
}

/** An ISO day in words, on one line. */
const inWords = (day: string) => oneLine(dayName(endOfDay(day)));

/** The rules that name a version of a figure. */
const versionRules = (figure: Figure): Rule[] => [
  {
    key: "FirstPrint",
    name: "First print",
    hint: "The first version, revised or not",
    policy: { tag: "FirstPrint", values: undefined },
  },
  ...figure.series.labels.slice(1).map((l): Rule => ({
    key: l,
    name: LABEL_NAMES[l] ?? l,
    hint: "This version and no other",
    policy: { tag: "Label", values: [l] },
  })),
];

/** The rule that names a day. */
const dateRule = (day: string): Rule => ({
  key: "AsOf",
  name: "As of a date",
  hint: `The latest version on the oracle that was out by ${inWords(day)}`,
  policy: { tag: "AsOf", values: [endOfDay(day)] },
});

/**
 * Asks the oracle for one figure under each of `rules`. New `rules` are asked again, so memoize
 * them.
 */
function useAnswers(
  deployment: Deployment | undefined,
  figure: Figure,
  period: number,
  rules: readonly Rule[],
) {
  const calls = useMemo(
    () =>
      deployment && period
        ? Object.fromEntries(
            rules.map(({ policy }) => [
              question(deployment, figure, period, policy),
              () => readResolution(deployment, figure.series.id, period, policy),
            ]),
          )
        : undefined,
    [deployment, figure, period, rules],
  );
  const read = useReadings(calls);
  return rules.map((r) => ({ ...r, a: read(question(deployment, figure, period, r.policy)) }));
}
const question = (d: Deployment | undefined, figure: Figure, period: number, p: Policy) =>
  `${d?.file}/${figure.series.id}/${period}/${policyText(p)}`;

function explain(figure: Figure, { key, a }: Rule & { a: Answer }): string {
  if (a.state === "loading") return "Asking the oracle";
  if (a.state === "failed") return "Couldn’t be read just now";
  const r = a.value;
  if (r.tag === "Ready")
    return `${LABEL_NAMES[r.values[1]] ?? r.values[1]}, ${oneLine(figure.value(r.values[0]))}`;
  if (r.tag === "Unavailable") return "This version was cancelled";
  return key === "AsOf" ? "No answer yet" : "No final version yet";
}

function summary(answers: readonly Answer[], outcomes: number): string {
  if (outcomes > 1) return "Same question, opposite outcomes. Only the rule differs.";
  if (answers.some((a) => a.state === "loading")) return "Asking the oracle…";
  if (answers.some((a) => a.state === "failed"))
    return "Some answers couldn’t be read from the oracle. Reload the page to ask again.";
  const final = new Map(
    answers.flatMap((a) =>
      a.state === "ok" && a.value.tag === "Ready"
        ? [[a.value.values[1], a.value.values[0]] as const]
        : [],
    ),
  );
  if (final.size === 0) return "Nothing is final for this period yet.";
  if (final.size === 1)
    return "Only one version is final so far, so every rule that has an answer gives the same outcome.";
  if (new Set(final.values()).size === 1)
    return "The final versions all give the same figure, so no threshold splits them.";
  return "Every final version gives the same outcome at this threshold. Move the slider between two of them to split it.";
}

/**
 * Heights for the labels of marks at these fractions of the scale, in ascending order. Labels of
 * neighbours would overlap, so they stand like flags, each starting at its own stem and lower than
 * the one before it: no stem crosses a label. A phone needs that sooner than a wide screen.
 */
export function flags(at: readonly number[]): {
  spacing: "" | "close" | "crowded";
  tiers: number[];
} {
  const gaps = at.slice(1).map((x, i) => x - at[i]!);
  const nearest = Math.min(1, ...gaps);
  const tiers = at.map(() => 0);
  for (let i = gaps.length - 1; i >= 0; i--) if (gaps[i]! < 0.45) tiers[i] = tiers[i + 1]! + 1;
  return { spacing: nearest < 0.3 ? "crowded" : nearest < 0.45 ? "close" : "", tiers };
}

/**
 * The versions of one period on a line, with the threshold as the handle that splits it into NO and
 * YES.
 */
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
    <div
      className={`scale ${spacing}`}
      style={{ "--at": at(threshold), "--steps": Math.max(0, ...tiers) } as CSSProperties}
    >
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

export function TryIt({ deployment, asked }: { deployment?: Deployment; asked?: Asked }) {
  const subjects = useMemo(
    () =>
      deployment
        ? FIGURES.map((figure) => ({
            figure,
            periods: askablePeriods(deployment, figure.series),
          })).filter((s) => s.periods.length > 0)
        : [],
    [deployment],
  );
  const [chosen, setChosen] = useState<Asked>(
    asked ?? { figure: GDP_GROWTH, period: HEADLINE.period },
  );
  const subject = subjects.find((s) => s.figure === chosen.figure) ?? subjects[0];
  const { figure, periods } = subject ?? { figure: GDP_GROWTH, periods: [] };
  const period = periods.includes(chosen.period) ? chosen.period : (periods[0] ?? 0);
  /** What the visitor changed in the question that the period opened with. */
  const [changed, setChanged] = useState<{ cmp?: Cmp; threshold?: number }>({});
  const [days, setDays] = useState<Record<number, string>>({});
  const [picked, setPicked] = useState("FirstPrint");

  const known = useMemo(
    () => (deployment ? knownValues(deployment, figure.series, period) : []),
    [deployment, figure, period],
  );
  const { cmp, threshold } = { ...opening(known.map((k) => k.value)), ...changed };
  const day = days[period] ?? defaultDay(known);
  // Apart, so that a new date asks for that rule only.
  const onVersion = useAnswers(
    deployment,
    figure,
    period,
    useMemo(() => versionRules(figure), [figure]),
  );
  const onDate = useAnswers(
    deployment,
    figure,
    period,
    useMemo(() => [dateRule(day)], [day]),
  );

  function pick(next: Asked) {
    setChosen(next);
    setChanged({});
  }
  // Each click on a link asks anew, so a second click on the same one starts its question over.
  const [followed, setFollowed] = useState(asked);
  if (asked && asked !== followed) {
    setFollowed(asked);
    pick(asked);
  }

  if (!deployment || !period)
    return <Section id="try" tint title={TITLE} say="No oracle in this build." />;

  const results = [...onVersion, ...onDate].map((r) => ({
    ...r,
    v: r.a.state === "ok" ? verdict(r.a.value, cmp, BigInt(threshold)) : undefined,
  }));
  const decided = new Set(results.map((r) => r.v).filter((v) => v === "YES" || v === "NO"));
  const current = results.find((r) => r.key === picked) ?? results[0]!;
  const ready =
    current.a.state === "ok" && current.a.value.tag === "Ready"
      ? current.a.value.values
      : undefined;
  const oracle = deployment.contracts.oracle;
  const firstDay = isoDay(known[0]?.releasedAt ?? 0);

  return (
    <Section
      id="try"
      tint
      title={TITLE}
      say={
        <>
          The oracle contract on {deployment.network} answers here, as it answers a market that
          settles. Pick a figure, move the threshold and choose which version counts.
        </>
      }
    >
      <div className="ask">
        <div className="ask-top">
          <Segments
            aria-label="Figure"
            options={subjects}
            chosen={subject}
            name={(s) => s.figure.name}
            onChoose={(s) =>
              pick({
                figure: s.figure,
                period: s.periods.find((p) => disagree(deployment, s.figure, p)) ?? s.periods[0]!,
              })
            }
          />
          {periods.length > 1 && (
            <Segments
              aria-label="Period"
              options={periods}
              chosen={period}
              name={(p) => figure.period(p)}
              onChoose={(p) => pick({ figure, period: p })}
            />
          )}
        </div>

        <p className="question" data-testid="question">
          {figure.ask(period)}{" "}
          <button
            type="button"
            className="swap"
            title="Switch between above and at least"
            onClick={() => setChanged({ ...changed, cmp: cmp === "Gt" ? "Gte" : "Gt" })}
          >
            {CMP_WORDS[cmp]}
          </button>{" "}
          {figure.threshold(threshold)}?
        </p>
        <Scale
          figure={figure}
          known={known}
          threshold={threshold}
          cmp={cmp}
          onChange={(t) => setChanged({ ...changed, threshold: t })}
        />

        <div className="ask-body">
          <div>
            <div role="group" aria-label="Settlement rule">
              {results.map((r) => (
                <button
                  key={r.key}
                  type="button"
                  aria-pressed={r.key === current.key}
                  className="rule"
                  onClick={() => setPicked(r.key)}
                >
                  <span className="rule-name">{r.name}</span>
                  <span className="rule-hint">{r.hint}</span>
                  <span className="rule-why">{explain(figure, r)}</span>
                  <Stamp is={r.v} failed={r.a.state === "failed"} />
                </button>
              ))}
            </div>
            {current.key === "AsOf" && (
              <div className="as-of">
                <label>
                  As of the end of{" "}
                  <input
                    key={period}
                    type="date"
                    defaultValue={day}
                    min={firstDay}
                    max="9999-12-31"
                    // Half a typed year is a date too, such as 0202-12-01. Only one with something
                    // to answer is asked.
                    onChange={({ target }) => {
                      if (target.value.length === 10 && target.value >= firstDay)
                        setDays((old) => ({ ...old, [period]: target.value }));
                    }}
                    onBlur={({ target }) => {
                      target.value = day;
                    }}
                  />{" "}
                  (UTC)
                </label>
                <p>
                  The oracle gives this answer {until(oracle.as_of_grace)} later, after{" "}
                  {oneLine(dayName(endOfDay(day) + BigInt(oracle.as_of_grace)))}, so that every
                  version out by your date has time to reach it.
                </p>
              </div>
            )}
            <p className={`split ${decided.size > 1 ? "is-split" : ""}`} role="status">
              {summary(
                results.map((r) => r.a),
                decided.size,
              )}
            </p>
          </div>

          <div className="call">
            <h3>What the contract asks</h3>
            <code>
              oracle.resolve({figure.series.id}, {period}, {policyText(current.policy)})
              <span className="call-answer">
                {current.a.state === "ok"
                  ? resolutionCode(current.a.value)
                  : current.a.state === "failed"
                    ? `Couldn’t be read: ${current.a.why}`
                    : "…"}
              </span>
            </code>
            <p>
              {ready
                ? `${ready[0]} means ${figure.value(ready[0])}. ${figure.by} released it on ${(figure.daysOnly ? dayName : utc)(ready[2])}.`
                : current.v === "WAIT"
                  ? "A market on this rule keeps waiting. If its deadline passes first, it refunds everyone."
                  : ""}
            </p>
            {figure.note && (
              <p>
                <strong>{figure.note.lead}.</strong> {figure.note.text}
              </p>
            )}
            <p className="links">
              <a href="#build">Use this call in your contract</a>
              <Ext href={explorer(deployment).contract(oracle.id)}>Oracle contract</Ext>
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
          rule: current.key === "AsOf" ? `As of ${inWords(day)}` : current.name,
        }}
        expected={current.v}
      />
    </Section>
  );
}
