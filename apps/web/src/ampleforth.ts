/**
 * The daily runs of Ampleforth's contract around BEA's revision of 2023, from fixtures/feeds/
 * (`pnpm fetch:evidence feeds`).
 */
import found from "../../../fixtures/feeds/ampleforth-bea-revision.json";

export const { base, bea, needless, proposal, runs, wrong } = found;

/**
 * The first run that divided figures of two scales, the last one before it and the first after the
 * fix.
 */
export const first = runs.find((r) => r.at === wrong.from)!;
export const before = runs[runs.indexOf(first) - 1]!;
export const after = runs.find((r) => !r.index)!;

/** A target in dollars, "$1.104". */
export const target = (figure: string) => `$${Number(figure).toFixed(3)}`;

/** What all tokens were worth at the contract's own price on the first wrong day. */
export const worth = `$${Math.round((Number(first.price) * Number(first.supply)) / 1e6)} million`;
