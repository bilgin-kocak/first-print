/**
 * What .github/workflows/due.yml does in one hourly pass (PLAN C33): puts the
 * scheduled figures that are out on the oracle, then settles the markets that
 * can be settled. The run fails when a person has to look at something, because
 * GitHub then writes to one.
 */
import {
  versionName,
  type Deployment,
  type MarketRecord,
  type VersionKey,
} from "@first-print/chain";
import { FetchError, RefusedError } from "@first-print/watcher";
import { marketClosed, missingFigures } from "./live-state";
import { SCHEDULE_PATH, type Release } from "./next-markets";

/**
 * Figures that are out by `now`, that an open market waits for, and that the oracle doesn't hold
 * yet. Oldest first: it takes them in order.
 */
export function dueReleases(d: Deployment, releases: readonly Release[], now: number): Release[] {
  return releases
    .filter((r) => Date.parse(r.released_at) <= now)
    .filter((r) => missingFigures(d, r).length > 0)
    .filter((r) =>
      d.markets.some((m) => m.series === r.series && m.period === r.period && !marketClosed(m)),
    )
    .sort((a, b) => a.released_at.localeCompare(b.released_at));
}

const DAY = 86_400_000;

export interface DueSteps {
  /**
   * Extracts, attests and proposes. Throws when the figure isn't there yet or doesn't check out.
   */
  record(r: Release): Promise<void>;
  settle(markets: readonly MarketRecord[]): Promise<void>;
  /** The figures of these markets that were challenged and that nobody has ruled on yet. */
  disputed(markets: readonly MarketRecord[]): Promise<VersionKey[]>;
  log(msg: string): void;
}

/** GitHub starts scheduled runs late now and then, so one hour a day could go by without a pass. */
const ALARM_HOURS = [14, 15];

/** The figure isn't out or doesn't check out yet, or a server is down: the next pass may get it. */
const canWait = (e: unknown): boolean =>
  e instanceof RefusedError || e instanceof FetchError || (e instanceof Error && canWait(e.cause));

const names = (figures: readonly VersionKey[]) => figures.map(versionName).join(", ");

/**
 * A figure that can't be recorded yet is left for the next pass. Once it has
 * been out for two days, a daily pass or two fail over it. Every pass fails
 * over a figure that waits for a ruling and over any other error, but not
 * before the rest is done.
 */
export async function duePass(
  d: Deployment,
  releases: readonly Release[],
  now: number,
  s: DueSteps,
): Promise<void> {
  const errors: unknown[] = [];
  const due = dueReleases(d, releases, now);
  if (!due.length) s.log("no scheduled figure is waiting to be recorded");
  for (const r of due) {
    s.log(`due since ${r.released_at}: ${names(missingFigures(d, r))}`);
    try {
      await s.record(r);
    } catch (e) {
      s.log(`not recorded: ${(e as Error).message}`);
      if (!canWait(e)) errors.push(e);
    }
  }

  const waiting = () =>
    d.markets.filter((m) => !marketClosed(m) && m.betting_closes_at * 1000 <= now);
  await s.settle(waiting()).catch((e: unknown) => errors.push(e));

  const disputed = await s.disputed(waiting()).catch((e: unknown) => {
    errors.push(e);
    return [];
  });
  if (disputed.length)
    errors.push(
      new Error(`challenged: ${names(disputed)}. Rule on it with the live action "rule".`),
    );

  const late = dueReleases(d, releases, now - 2 * DAY).flatMap((r) => missingFigures(d, r));
  if (late.length && ALARM_HOURS.includes(new Date(now).getUTCHours()))
    errors.push(
      new Error(
        `still missing two days after the release: ${names(late)}. If it was postponed, correct ${SCHEDULE_PATH}. If it will never come, use the live action "skip".`,
      ),
    );
  if (errors.length)
    throw new AggregateError(errors, errors.map((e) => (e as Error).message).join("\n"));
}
