/**
 * What .github/workflows/due.yml does in one hourly pass (PLAN C33): puts the
 * scheduled figures that are out on the oracle, then settles the markets and the
 * cover that can be settled.
 */
import type { CoverRecord, Deployment } from "@first-print/chain";
import { HourlyPass, names, waitingMarkets, type PassSteps } from "./hourly-pass";
import { coverClosed, marketClosed, missingFigures } from "./live-state";
import { SCHEDULE_PATH, type Release } from "./next-markets";

/** Whether an open market or an open offer of cover waits for this figure. */
const isAwaited = (d: Deployment, { series, period, label }: Release) =>
  d.markets.some((m) => m.series === series && m.period === period && !marketClosed(m)) ||
  (d.covers ?? []).some(
    (c) =>
      c.series === series &&
      c.period === period &&
      !c.settle &&
      c.later.includes(`Label(${label})`),
  );

/**
 * Figures that are out by `now`, that something waits for, and that the oracle doesn't hold yet.
 * Oldest first: it takes them in order.
 */
export function dueReleases(d: Deployment, releases: readonly Release[], now: number): Release[] {
  return releases
    .filter((r) => Date.parse(r.released_at) <= now)
    .filter((r) => missingFigures(d, r).length > 0)
    .filter((r) => isAwaited(d, r))
    .sort((a, b) => a.released_at.localeCompare(b.released_at));
}

const DAY = 86_400_000;

export interface DueSteps extends PassSteps {
  /**
   * Extracts, attests and proposes. Throws when the figure isn't there yet or doesn't check out.
   */
  record(r: Release): Promise<void>;
  /** Settles the offers whose answers are in, and leaves the others for a later pass. */
  settleCovers(covers: readonly CoverRecord[]): Promise<void>;
}

/** The hours in UTC at which a pass fails over a figure that has been out for two days. */
const ALARM_HOURS = [14, 15] as const;

export async function duePass(
  d: Deployment,
  releases: readonly Release[],
  now: number,
  s: DueSteps,
): Promise<void> {
  const pass = new HourlyPass(now, s);
  const due = dueReleases(d, releases, now);
  if (!due.length) s.log("no scheduled figure is waiting to be recorded");
  for (const r of due) {
    s.log(`due since ${r.released_at}: ${names(missingFigures(d, r))}`);
    await pass.attempt(s.record(r), "not recorded");
  }

  await pass.must(s.settle(waitingMarkets(d, now)));
  const sold = () =>
    (d.covers ?? []).filter((c) => !coverClosed(c) && c.sales_close_at * 1000 <= now);
  await pass.must(s.settleCovers(sold()));

  await pass.noDisputes(
    [...waitingMarkets(d, now), ...sold()],
    '. Rule on it with the live action "rule".',
  );
  pass.noneLate(
    dueReleases(d, releases, now - 2 * DAY).flatMap((r) => missingFigures(d, r)),
    ALARM_HOURS,
    (late) =>
      `still missing two days after the release: ${late}. If it was postponed, correct ${SCHEDULE_PATH}. If it will never come, use the live action "skip".`,
  );
  pass.end();
}
