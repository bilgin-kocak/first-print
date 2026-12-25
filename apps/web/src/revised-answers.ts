/**
 * Every question that Kalshi has settled on US jobs and growth, next to the official estimates that
 * followed, from fixtures/markets/ (`pnpm fetch:evidence answers`). The estimates come from the St.
 * Louis Fed's archive of past versions.
 */
import found from "../../../fixtures/markets/revised-answers.json";
import { GDP } from "./data";

interface Tally {
  reports: number;
  questions: number;
  contracts: string;
}

/** One month's or quarter's figure, and what was asked about it. */
export interface Report {
  period: string;
  paid: { on: string; figure: string; official: boolean };
  /** The next two official estimates: [release day, figure]. */
  later: Array<[string, string]>;
  /** [above, what Kalshi paid, contracts traded] */
  questions: Array<[string, string, string]>;
  /** The questions that one of the later estimates answers the other way. */
  changed: string[];
}

export interface Answers {
  questions_url: string;
  /**
   * The reports that a later estimate followed, and those of them with an answer that it changed.
   */
  followed: Tally;
  changed: Tally;
  reports: Report[];
}

// TypeScript reads the pairs in a JSON file as lists of any length.
export const { jobs, growth } = found as unknown as Record<"jobs" | "growth", Answers>;

const list = new Intl.ListFormat("en-US");

/** What happened to one report's questions, in words. `figure` writes a number of its kind. */
export function told(
  figure: (n: string) => string,
  r: Report,
): { figures: string; answers: string } {
  const later = r.later.map(([, f]) => figure(f));
  const figures = `Kalshi paid on ${figure(r.paid.figure)}${r.paid.official ? "" : ", before any official figure was out"}. ${
    later.length > 1
      ? `The next two estimates were ${list.format(later)}.`
      : `The next estimate was ${later[0]}.`
  }`;
  if (r.changed.length === 0)
    return { figures, answers: `All ${r.questions.length} answers stood.` };
  const changed = r.questions
    .filter(([above]) => r.changed.includes(above))
    .sort((a, b) => Number(a[0]) - Number(b[0]));
  const sides = ["yes", "no"].flatMap((side) => {
    const above = changed.filter(([, paid]) => paid === side).map(([n]) => `“above ${figure(n)}”`);
    return above.length ? [`${side.toUpperCase()} on ${list.format(above)}`] : [];
  });
  return {
    figures,
    answers: `${changed.length} of ${r.questions.length} answers changed: it had paid ${sides.join(", and ")}.`,
  };
}

/**
 * What BEA had published for one estimate of GDP. It can be out days before Commerce posts the hash
 * of its document. Nothing settles on it.
 */
export function published(
  period: number,
  label: string,
): { on: string; figure: string } | undefined {
  const report = growth.reports.find(
    (r) => r.period === `${Math.floor(period / 10)}-Q${period % 10}`,
  );
  // Without an official first figure, the ones that followed can't be counted as second and third.
  if (!report?.paid.official) return undefined;
  return [report.paid, ...report.later.map(([on, figure]) => ({ on, figure }))][
    (GDP.labels as readonly string[]).indexOf(label)
  ];
}
