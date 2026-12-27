/**
 * How close a figure came to the line of a question, and how often a later estimate changed an
 * answer that close (fixtures/markets/revised-answers.json, PLAN C31 and C42).
 */

/** One published figure and the questions that were paid on it. */
export interface PaidReport {
  paid: { figure: string };
  /** The official estimates that followed. */
  later: readonly unknown[];
  /** Each begins with its line: YES is above it. */
  questions: ReadonlyArray<readonly [above: string, ...rest: unknown[]]>;
  /** The lines whose answer a later estimate changed. */
  changed: readonly string[];
}

/** How the questions on one kind of figure are measured. */
export interface Measure {
  /** Turns the figures, decimals such as "147000" and "0.5", into the units the oracle counts in. */
  unit: number;
  /** The distances that are told apart, in those units, each with its words. */
  edges: ReadonlyArray<readonly [upTo: number, words: string]>;
}

/** The oracle counts thousands of jobs. */
export const JOBS_MEASURE: Measure = {
  unit: 1 / 1000,
  edges: [
    [25, "Within 25,000 of the line"],
    [50, "25,000 to 50,000 away"],
    [100, "50,000 to 100,000 away"],
    [Infinity, "Further away"],
  ],
};

/** The oracle counts tenths of a percentage point. */
export const GROWTH_MEASURE: Measure = {
  unit: 10,
  edges: [
    [2, "Within 0.2 points of the line"],
    [5, "0.2 to 0.5 points away"],
    [10, "0.5 to 1 point away"],
    [Infinity, "Further away"],
  ],
};

/** Questions whose line lay between two distances from the figure, and those that changed. */
export interface Bucket {
  /** The larger of the two. */
  upTo: number;
  words: string;
  asked: number;
  changed: number;
}

/** A decimal in units. The last digits of a product are noise. */
export const toUnits = (figure: string, { unit }: Measure) =>
  Number((Number(figure) * unit).toFixed(6));

/** How far the figure that was paid on lay from the line of a question. */
export const distance = (r: PaidReport, above: string, m: Measure) =>
  Number(Math.abs(toUnits(r.paid.figure, m) - toUnits(above, m)).toFixed(6));

/** Counts the questions of all reports that a later estimate followed, by that distance. */
export function buckets(reports: readonly PaidReport[], m: Measure): Bucket[] {
  const asked = reports
    .filter((r) => r.later.length > 0)
    .flatMap((r) =>
      r.questions.map(([above]) => ({
        far: distance(r, above, m),
        changed: r.changed.includes(above),
      })),
    );
  return m.edges.map(([upTo, words], i) => {
    const here = asked.filter((q) => q.far <= upTo && q.far > (m.edges[i - 1]?.[0] ?? -1));
    return { upTo, words, asked: here.length, changed: here.filter((q) => q.changed).length };
  });
}

/** The bucket that a distance falls into. The last one has no end. */
export const bucketOf = (all: readonly Bucket[], far: number): Bucket =>
  all.find((b) => far <= b.upTo)!;

/** How many of a hundred such answers changed. Cover on 100 XLM costs that, and at least 1. */
export const coverPrice = (b: Bucket): number =>
  Math.max(1, Math.round((100 * b.changed) / b.asked));
