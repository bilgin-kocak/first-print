/**
 * The questions that the page sells cover on: those that Kalshi has settled on a figure whose later
 * versions are final on the oracle.
 */
import {
  GROWTH_MEASURE,
  JOBS_MEASURE,
  bucketOf,
  buckets,
  distance,
  toUnits,
  type Bucket,
  type Measure,
} from "@first-print/core";
import type { CoverRecord, Outcome } from "@first-print/chain/records";
import schedule from "../../../fixtures/schedule/next.json";
import type { Deployment } from "./data";
import { GDP_GROWTH, JOBS, type Figure } from "./figures";
import { knownValues, yesNo, type KnownValue } from "./question";
import { growth, jobs, type Report } from "./revised-answers";

/** One of Kalshi's kinds of question. */
interface Kind {
  figure: Figure;
  reports: readonly Report[];
  measure: Measure;
  /** A distance in words. */
  far: (n: number) => string;
  /** Kalshi's name of a period: "2025-06" or "2026-Q3". */
  period: (name: string) => number;
}

const KINDS: readonly Kind[] = [
  {
    figure: JOBS,
    reports: jobs.reports,
    measure: JOBS_MEASURE,
    far: (n) => `${n},000 jobs`,
    period: (name) => Number(name.replace("-", "")),
  },
  {
    figure: GDP_GROWTH,
    reports: growth.reports,
    measure: GROWTH_MEASURE,
    far: (n) => `${n / 10} ${n === 10 ? "point" : "points"}`,
    period: (name) => Number(name.replace("-Q", "")),
  },
];

/** The jobs questions that were closest. */
export const CLOSEST_JOBS = buckets(jobs.reports, JOBS_MEASURE)[0]!;

export interface CoverQuestion {
  /** The line, at the oracle's scale: YES is above it. */
  above: number;
  /** What Kalshi paid. */
  paid: Outcome;
  /** How far the first figure was from the line, in words. Empty if it stood on it. */
  far: string;
  bucket: Bucket;
}

/** A report that cover can be bought on. */
export interface Coverable {
  figure: Figure;
  period: number;
  /** The figure that Kalshi paid on, and the later ones on the oracle. */
  first: KnownValue;
  later: KnownValue[];
  history: Bucket[];
  /** Those closest to the figure, by their line, lowest first. */
  questions: CoverQuestion[];
  /** The question it opens with: the closest one that a later figure changed, or else the closest. */
  opens: CoverQuestion;
}

/** How many of a report's questions to offer: those closest to its figure. */
const SHOWN = 7;

/**
 * The reports that cover can be bought on, jobs first, then the newest. One whose own offer still
 * waits for a figure isn't among them: its answer isn't known yet.
 */
export function coverable(d: Deployment): Coverable[] {
  const waits = ({ series }: Figure, period: number) =>
    d.covers?.some((c) => !c.settle && c.series === series.id && c.period === period);
  return KINDS.flatMap(({ figure, reports, measure, far: words, period: numbered }) => {
    const history = buckets(reports, measure);
    return reports.flatMap((r) => {
      const period = numbered(r.period);
      if (waits(figure, period)) return [];
      // Kalshi's chart follows the next two estimates, so the cover does too.
      const [first, ...rest] = knownValues(d, figure.series, period).slice(0, 3);
      if (!first || !rest.length) return [];
      if (toUnits(r.paid.figure, measure) !== first.value) return [];
      const byDistance = r.questions
        .flatMap(([line, paid]) => {
          const above = toUnits(line, measure);
          const n = distance(r, line, measure);
          // The oracle can't hold a line between two of its steps, such as 1.25%.
          return Number.isInteger(above)
            ? [{ above, paid: yesNo(paid === "yes"), n, bucket: bucketOf(history, n) }]
            : [];
        })
        .sort((a, b) => a.n - b.n)
        .slice(0, SHOWN)
        .map(({ n, ...q }) => ({ ...q, far: n ? words(n) : "" }));
      const questions = byDistance.toSorted((a, b) => a.above - b.above);
      const opens = byDistance.find((q) => changes({ first, later: rest }, q)) ?? byDistance[0]!;
      return [{ figure, period, first, later: rest, history, questions, opens }];
    });
  }).sort((a, b) => Number(b.figure === JOBS) - Number(a.figure === JOBS) || b.period - a.period);
}

/** An offer of cover on a figure that is still to be revised, or was when it opened. */
export interface Standing {
  record: CoverRecord;
  figure: Figure;
  first: KnownValue;
  question: CoverQuestion;
  /** The later figures that can change the answer, and when each is due. */
  revisions: Array<{ label: string; releasedAt: string }>;
}

/** The offer of `d` that waits for figures of the release schedule. */
export function standing(d: Deployment): Standing | undefined {
  for (const record of d.covers ?? []) {
    const revisions = record.later.flatMap((policy) =>
      schedule.releases
        .filter(
          (r) =>
            r.series === record.series &&
            r.period === record.period &&
            policy === `Label(${r.label})`,
        )
        .map((r) => ({ label: r.label, releasedAt: r.released_at })),
    );
    const kind = KINDS.find((k) => k.figure.series.id === record.series);
    const report = kind?.reports.find((r) => kind.period(r.period) === record.period);
    if (!kind || !report || revisions.length !== record.later.length) continue;
    const { figure, reports, measure, far } = kind;
    const [first] = knownValues(d, figure.series, record.period);
    const above = Number(record.threshold);
    const asked = report.questions.find(([line]) => toUnits(line, measure) === above);
    if (!first || !asked) continue;
    const n = distance(report, asked[0], measure);
    const question = {
      above,
      paid: yesNo(asked[1] === "yes"),
      far: n ? far(n) : "",
      bucket: bucketOf(buckets(reports, measure), n),
    };
    return { record, figure, first, question, revisions };
  }
  return undefined;
}

/** The first later figure that answers the question the other way. */
export const changes = (
  { first, later }: Pick<Coverable, "first" | "later">,
  { above }: Pick<CoverQuestion, "above">,
): KnownValue | undefined => later.find((v) => v.value > above !== first.value > above);
