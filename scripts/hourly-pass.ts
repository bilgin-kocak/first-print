/**
 * What the hourly passes on GitHub have in common (due.ts, weather.ts). A step that fails doesn't
 * keep the others from being made. The run fails at the end if a person has to look at something,
 * because GitHub then writes to one.
 */
import {
  versionName,
  type Deployment,
  type MarketRecord,
  type VersionKey,
} from "@first-print/chain";
import { FetchError, RefusedError } from "@first-print/watcher";
import { marketClosed, type Period } from "./live-state";

export interface PassSteps {
  settle(markets: readonly MarketRecord[]): Promise<void>;
  /** The figures of these periods that were challenged and that nobody has ruled on yet. */
  disputed(periods: readonly Period[]): Promise<VersionKey[]>;
  log(msg: string): void;
}

/** The figure isn't out or doesn't check out yet, or a server is down: the next pass may get it. */
export const canWait = (e: unknown): boolean =>
  e instanceof RefusedError || e instanceof FetchError || (e instanceof Error && canWait(e.cause));

export const names = (figures: readonly VersionKey[]) => figures.map(versionName).join(", ");

/** The markets that nobody can bet on any more and that aren't settled and paid out yet. */
export const waitingMarkets = (d: Deployment, now: number): MarketRecord[] =>
  d.markets.filter((m) => !marketClosed(m) && m.betting_closes_at * 1000 <= now);

export class HourlyPass {
  private readonly errors: unknown[] = [];

  constructor(
    private readonly now: number,
    private readonly s: PassSteps,
  ) {}

  /** A step that a later pass can still make: only an error that waiting won't cure is kept. */
  async attempt(step: Promise<void>, what: string): Promise<void> {
    try {
      await step;
    } catch (e) {
      this.s.log(`${what}: ${(e as Error).message}`);
      if (!canWait(e)) this.errors.push(e);
    }
  }

  /** A step that has to work. */
  async must<T>(step: Promise<T>): Promise<T | undefined> {
    try {
      return await step;
    } catch (e) {
      this.errors.push(e);
      return undefined;
    }
  }

  /** Every pass fails over a figure that waits for a ruling. */
  async noDisputes(periods: readonly Period[], whatToDo = ""): Promise<void> {
    const disputed = (await this.must(this.s.disputed(periods))) ?? [];
    if (disputed.length) this.errors.push(new Error(`challenged: ${names(disputed)}${whatToDo}`));
  }

  /**
   * Fails over figures that are long overdue, once a day. GitHub starts scheduled runs late now and
   * then, so one hour a day could go by without a pass: hence two.
   */
  noneLate(
    late: readonly VersionKey[],
    hours: readonly [number, number],
    say: (figures: string) => string,
  ): void {
    if (late.length && hours.includes(new Date(this.now).getUTCHours()))
      this.errors.push(new Error(say(names(late))));
  }

  /** Throws what has gone wrong. */
  end(): void {
    if (this.errors.length)
      throw new AggregateError(
        this.errors,
        this.errors.map((e) => (e as Error).message).join("\n"),
      );
  }
}
