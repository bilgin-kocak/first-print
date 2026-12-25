import { useState, type CSSProperties, type PointerEvent } from "react";
import { millions } from "@first-print/core";
import found from "../../../../fixtures/markets/revised-answers.json";
import { REPO_URL } from "../config";
import { Ext } from "./ui";

interface Tally {
  reports: number;
  questions: number;
  contracts: string;
}
interface Report {
  period: string;
  paid: { on: string; figure: string; official: boolean };
  /** The next two official estimates: [release day, figure]. */
  later: Array<[string, string]>;
  /** [above, what Kalshi paid, contracts traded] */
  questions: Array<[string, string, string]>;
  /** The questions that one of the later estimates answers the other way. */
  changed: string[];
}
interface Answers {
  followed: Tally;
  changed: Tally;
  reports: Report[];
}
const { jobs, growth } = found as unknown as Record<"jobs" | "growth", Answers>;

const minus = (s: string) => s.replace("-", "−");
const list = new Intl.ListFormat("en-US");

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

const JOBS: Kind = {
  title: "Jobs added in a month",
  each: "reports",
  answers: jobs,
  step: 100_000,
  axis: (n) => (n === 0 ? "0" : minus(`${n / 1000}K`)),
  figure: (s) => minus(Number(s).toLocaleString("en-US")),
  period: (p) => new Date(`${p}-01T00:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" }),
  opens: "2025-06",
};
const GROWTH: Kind = {
  title: "GDP growth in a quarter",
  each: "quarters",
  answers: growth,
  step: 2,
  axis: (n) => minus(`${n}%`),
  figure: (s) => minus(`${s}%`),
  period: (p) => p.split("-").reverse().join(" "),
  opens: "2026-Q3",
};

/** What happened to one report's questions, in words. */
export function told(kind: Pick<Kind, "figure">, r: Report): { figures: string; answers: string } {
  const later = r.later.map(([, f]) => kind.figure(f));
  const figures = `Kalshi paid on ${kind.figure(r.paid.figure)}${r.paid.official ? "" : ", before any official figure was out"}. ${
    later.length > 1 ? `The next two estimates were ${list.format(later)}.` : `The next estimate was ${later[0]}.`
  }`;
  if (r.changed.length === 0) return { figures, answers: `All ${r.questions.length} answers stood.` };
  const changed = r.questions.filter(([above]) => r.changed.includes(above)).sort((a, b) => Number(a[0]) - Number(b[0]));
  const sides = ["yes", "no"].flatMap((side) => {
    const above = changed.filter(([, paid]) => paid === side).map(([n]) => `“above ${kind.figure(n)}”`);
    return above.length ? [`${side.toUpperCase()} on ${list.format(above)}`] : [];
  });
  return { figures, answers: `${changed.length} of ${r.questions.length} answers changed: it had paid ${sides.join(", and ")}.` };
}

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
  const { figures: said, answers } = told(kind, report);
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
      <div className="often-plot" onPointerMove={pick} onPointerDown={pick} style={{ "--columns": reports.length } as CSSProperties}>
        {lines.map((n) => (
          <span key={n} className={`often-line ${n === 0 ? "often-zero" : ""}`} style={{ bottom: up(n) }} aria-hidden="true">
            <span>{kind.axis(n)}</span>
          </span>
        ))}
        {reports.map((r, i) => {
          const [paid, ...later] = figures[i]! as [number, ...number[]];
          const [bottom, top] = [Math.min(...figures[i]!), Math.max(...figures[i]!)];
          return (
            <span key={r.period} className={`often-column ${r.changed.length ? "is-changed" : ""} ${i === picked ? "is-picked" : ""}`} aria-hidden="true">
              <i className="often-stem" style={{ bottom: up(bottom), height: `calc(${up(top)} - ${up(bottom)})` }} />
              {later.map((n, j) => (
                <i key={j} className="often-dot" style={{ bottom: up(n) }} />
              ))}
              <i className="often-ring" style={{ bottom: up(paid) }} />
            </span>
          );
        })}
        <input
          type="range"
          min={0}
          max={reports.length - 1}
          value={picked}
          onChange={(e) => setPicked(Number(e.target.value))}
          aria-label={`${kind.title}: choose one of the ${reports.length} ${kind.each}`}
          aria-valuetext={`${kind.period(report.period)}. ${said} ${answers}`}
        />
      </div>
      <div className="often-years" aria-hidden="true" style={{ "--columns": reports.length } as CSSProperties}>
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

/** How often the version decides: every question Kalshi has settled on US jobs and growth, next to the estimates that followed. */
export function Often() {
  const changed = jobs.changed.questions + growth.changed.questions;
  const followed = jobs.followed.questions + growth.followed.questions;
  const contracts = millions(Number(jobs.changed.contracts) + Number(growth.changed.contracts));
  return (
    <section id="often" className="band" aria-labelledby="often-h">
      <div className="wrap">
        <div className="say">
          <h2 id="often-h">
            After {jobs.changed.reports} of {jobs.followed.reports} jobs reports, a revision changed an answer that was already paid
          </h2>
          <p>
            Kalshi pays on the first figure, as its rules say. We compared every question it has settled on US jobs and growth with the
            next two official estimates. For {changed} of the {followed} ({Math.round((100 * changed) / followed)}%), at least one of them gives
            the other answer. {contracts} contracts were traded on those. A sentence in the rules is enough where people settle a market.
            A contract that settles by itself needs the version on chain.
          </p>
        </div>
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
          <Chart kind={JOBS} />
          <Chart kind={GROWTH} />
        </div>
        <p className="quiet links often-links">
          <Ext href={`${REPO_URL}/blob/main/fixtures/markets/revised-answers.json`}>Every question and figure</Ext>
          <Ext href={found.jobs.questions_url}>Kalshi’s API</Ext>
          <Ext href="https://alfred.stlouisfed.org/series?seid=PAYEMS">Past versions, from the St. Louis Fed</Ext>
        </p>
      </div>
    </section>
  );
}
