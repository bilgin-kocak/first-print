import { useMemo, useState } from "react";
import { policyText } from "@first-print/chain/records";
import { explorer } from "../config";
import type { Deployment } from "../data";
import { FIGURES, GDP_GROWTH } from "../figures";
import { day as dayName, oneLine, span, utc } from "../format";
import { onMain, type Asked } from "../links";
import {
  CMP_WORDS,
  HEADLINE,
  askablePeriods,
  endOfDay,
  knownValues,
  opening,
  resolutionCode,
  verdict,
  type Cmp,
} from "../question";
import {
  dateRule,
  dayInWords,
  defaultDay,
  disagree,
  explain,
  isoDay,
  summary,
  useAnswers,
  versionRules,
} from "../try-it";
import { OpenMarket } from "./OpenMarket";
import { Scale } from "./Scale";
import { Ext, Section, Segments, Stamp } from "./ui";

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
                  The oracle gives this answer {span(oracle.as_of_grace)} later, after{" "}
                  {oneLine(dayName(endOfDay(day) + BigInt(oracle.as_of_grace)))}, so that every
                  version out by your date has time to reach it.
                </p>
              </div>
            )}
            <p className="split" role="status">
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
              <a href={onMain("#build")}>Use this call in your contract</a>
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
          rule: current.key === "AsOf" ? `As of ${dayInWords(day)}` : current.name,
        }}
        expected={current.v}
      />
    </Section>
  );
}
