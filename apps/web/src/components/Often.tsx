import { useMemo, useState, type CSSProperties, type PointerEvent } from "react";
import { millions } from "@first-print/core";
import { REPO_URL } from "../config";
import { CLOSEST_JOBS, coverable, standing, type Coverable, type CoverQuestion } from "../covered";
import type { Deployment } from "../data";
import { JOBS } from "../figures";
import { monthName, oneLine } from "../format";
import { growth, jobs, told, type Answers } from "../revised-answers";
import { BuyCover } from "./BuyCover";
import { StandingCover } from "./StandingCover";
import { Ext, Fold, Section, Segments } from "./ui";

const minus = (s: string) => s.replace("-", "−");

interface Kind {
  title: string;
  /** What a column stands for. */
  each: string;
  answers: Answers;
  /** The space between the lines across the chart. */
  step: number;
  axis: (n: number) => string;
  figure: (s: string) => string;
  period: (p: string) => string;
  /** The report the chart opens with. */
  opens: string;
}

const JOBS_CHART: Kind = {
  title: "Jobs added in a month",
  each: "reports",
  answers: jobs,
  step: 100_000,
  axis: (n) => (n === 0 ? "0" : minus(`${n / 1000}K`)),
  figure: (s) => minus(Number(s).toLocaleString("en-US")),
  // "2025-06"
  period: (p) => monthName(Number(p.replace("-", ""))),
  opens: "2025-06",
};
const GROWTH_CHART: Kind = {
  title: "GDP growth in a quarter",
  each: "quarters",
  answers: growth,
  step: 2,
  axis: (n) => minus(`${n}%`),
  figure: (s) => minus(`${s}%`),
  // "2026-Q3"
  period: (p) => p.split("-").reverse().join(" "),
  opens: "2026-Q3",
};

/** A column per report: a ring at the figure that was paid on, dots at the next two estimates. */
function Chart({ kind }: { kind: Kind }) {
  const reports = kind.answers.reports.filter((r) => r.later.length > 0);
  const [picked, setPicked] = useState(() => reports.findIndex((r) => r.period === kind.opens));
  const figures = reports.map((r) => [r.paid.figure, ...r.later.map(([, f]) => f)].map(Number));
  const all = figures.flat();
  const room = (Math.max(...all) - Math.min(...all)) * 0.07;
  const [low, high] = [Math.min(...all) - room, Math.max(...all) + room];
  const up = (n: number) => `${(((n - low) / (high - low)) * 100).toFixed(2)}%`;
  const lines: number[] = [];
  for (let n = Math.ceil(low / kind.step) * kind.step; n < high; n += kind.step) lines.push(n);

  const report = reports[picked]!;
  const { figures: said, answers } = told(kind.figure, report);
  const { followed, changed } = kind.answers;

  function pick(e: PointerEvent<HTMLDivElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    const i = Math.floor(((e.clientX - box.left) / box.width) * reports.length);
    setPicked(Math.min(reports.length - 1, Math.max(0, i)));
  }

  return (
    <figure className="often-chart" aria-label={kind.title}>
      <figcaption>
        <h3>{kind.title}</h3>
        <p>
          <strong>
            {changed.reports} of {followed.reports}
          </strong>{" "}
          {kind.each} had an answer that changed
        </p>
      </figcaption>
      <div
        className="often-plot"
        onPointerMove={pick}
        onPointerDown={pick}
        style={{ "--columns": reports.length } as CSSProperties}
      >
        {lines.map((n) => (
          <span
            key={n}
            className={`often-line ${n === 0 ? "often-zero" : ""}`}
            style={{ bottom: up(n) }}
            aria-hidden="true"
          >
            <span>{kind.axis(n)}</span>
          </span>
        ))}
        {reports.map((r, i) => {
          const [paid, ...later] = figures[i]! as [number, ...number[]];
          const [bottom, top] = [Math.min(...figures[i]!), Math.max(...figures[i]!)];
          return (
            <span
              key={r.period}
              className={`often-column ${r.changed.length ? "is-changed" : ""} ${i === picked ? "is-picked" : ""}`}
              aria-hidden="true"
            >
              <i
                className="often-stem"
                style={{ bottom: up(bottom), height: `calc(${up(top)} - ${up(bottom)})` }}
              />
              {later.map((n, j) => (
                <i key={j} className="often-dot" style={{ bottom: up(n) }} />
              ))}
              <i className="often-ring" style={{ bottom: up(paid) }} />
            </span>
          );
        })}
        <input
          className="over-chart"
          type="range"
          min={0}
          max={reports.length - 1}
          value={picked}
          onChange={(e) => setPicked(Number(e.target.value))}
          aria-label={`${kind.title}: choose one of the ${reports.length} ${kind.each}`}
          aria-valuetext={`${kind.period(report.period)}. ${said} ${answers}`}
        />
      </div>
      <div
        className="often-years"
        aria-hidden="true"
        style={{ "--columns": reports.length } as CSSProperties}
      >
        {reports.map((r, i) =>
          i === 0 || r.period.slice(0, 4) !== reports[i - 1]!.period.slice(0, 4) ? (
            <span key={r.period} style={{ gridColumnStart: i + 1 }}>
              {r.period.slice(0, 4)}
            </span>
          ) : null,
        )}
      </div>
      <p className="often-told">
        <strong>{kind.period(report.period)}</strong> {said} <b>{answers}</b>
      </p>
    </figure>
  );
}

/** How often a later figure changed the answer, by how close the first one was. */
function Closeness({ report, question }: { report: Coverable; question: CoverQuestion }) {
  return (
    <div className="near-bars">
      <h4>How often a later figure changed the answer</h4>
      <dl>
        {report.history.map((b) => (
          <div key={b.upTo} className={b === question.bucket ? "is-here" : undefined}>
            <dt>
              {b.words}
              {b === question.bucket && " (this question)"}
            </dt>
            <dd>
              <i style={{ width: `${(100 * b.changed) / b.asked}%` }} />
              <span>
                <strong>{Math.round((100 * b.changed) / b.asked)}%</strong> {b.changed} of {b.asked}
              </span>
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** Pick a question that Kalshi has settled, see how close it was, and buy cover on it. */
function Check({ deployment, reports }: { deployment: Deployment; reports: readonly Coverable[] }) {
  const [report, setReport] = useState(reports[0]!);
  const [picked, setPicked] = useState<CoverQuestion>();
  const question = picked && report.questions.includes(picked) ? picked : report.opens;
  const { figure, period, first } = report;
  return (
    <>
      <div className="near">
        <div>
          <Segments
            aria-label="Report"
            options={reports}
            chosen={report}
            name={(r) => `${r.figure === JOBS ? "Jobs" : "GDP"}, ${r.figure.period(r.period)}`}
            onChoose={setReport}
          />
          <h3>
            {figure.ask(period)} above {oneLine(figure.threshold(question.above))}?
          </h3>
          <p id="near-lines" className="quiet">
            Kalshi’s questions on this report, by their line
          </p>
          <Segments
            aria-labelledby="near-lines"
            options={report.questions}
            chosen={question}
            name={(q) => figure.threshold(q.above)}
            onChoose={setPicked}
          />
          <p className="near-first">
            The first figure was <strong>{figure.value(first.value)}</strong>, so Kalshi paid{" "}
            <strong>{question.paid}</strong>.{" "}
            {question.far ? `The line was ${question.far} away.` : "It stood right on the line."}
            {figure.note && ` ${figure.note.lead}.`}
          </p>
        </div>
        <Closeness report={report} question={question} />
      </div>
      <BuyCover deployment={deployment} ask={{ report, question }} />
    </>
  );
}

/**
 * How often the version decides: every question Kalshi has settled on US jobs and growth, next to
 * the estimates that followed.
 */
export function Often({
  deployment,
  onSoldOut,
}: {
  deployment?: Deployment;
  onSoldOut?: (soldOut: boolean) => void;
}) {
  const reports = useMemo(() => (deployment ? coverable(deployment) : []), [deployment]);
  const open = useMemo(
    () => (deployment?.contracts.cover ? standing(deployment) : undefined),
    [deployment],
  );
  const followed = jobs.followed.questions + growth.followed.questions;
  const changed = jobs.changed.questions + growth.changed.questions;
  const contracts = millions(Number(jobs.changed.contracts) + Number(growth.changed.contracts));
  const closest = CLOSEST_JOBS;
  return (
    <Section
      id="often"
      title="When it’s close, half of the paid answers change"
      say={
        <>
          Kalshi pays on the first figure, as its rules say. We compared the {followed} questions it
          has settled on US jobs and growth with the next two official estimates. When the first
          jobs figure came within 25,000 of the line, {closest.changed} of {closest.asked} answers
          changed.
        </>
      }
    >
      {deployment && open && (
        <StandingCover deployment={deployment} standing={open} onSoldOut={onSoldOut} />
      )}
      <div className="folds">
        {deployment && reports.length > 0 && (
          <Fold
            id="settled"
            title="See cover pay out in a minute"
            say="On Kalshi’s past questions, whose later figures are out"
            open={!open}
          >
            <Check deployment={deployment} reports={reports} />
          </Fold>
        )}
        <Fold
          id="reports"
          title={`After ${jobs.changed.reports} of ${jobs.followed.reports} jobs reports, a paid answer changed`}
          say="Every report, with the figures that followed"
        >
          <p className="often-say">
            For {changed} of the {followed} questions ({Math.round((100 * changed) / followed)}%),
            at least one of the next two estimates gives the other answer. {contracts} contracts
            were traded on those.
          </p>
          <p className="often-key">
            <span className="is-changed">
              <i className="often-ring" /> The figure Kalshi paid on
            </span>
            <span className="is-changed">
              <i className="often-dot" /> The next two official estimates
            </span>
            <span>
              <i className="often-dot" /> In grey, every answer stood
            </span>
          </p>
          <div className="often">
            <Chart kind={JOBS_CHART} />
            <Chart kind={GROWTH_CHART} />
          </div>
          <p className="quiet links often-links">
            <Ext href={`${REPO_URL}/blob/main/fixtures/markets/revised-answers.json`}>
              Every question and figure
            </Ext>
            <Ext href={jobs.questions_url}>Kalshi’s API</Ext>
            <Ext href="https://alfred.stlouisfed.org/series?seid=PAYEMS">
              Past versions, from the St. Louis Fed
            </Ext>
          </p>
        </Fold>
      </div>
    </Section>
  );
}
