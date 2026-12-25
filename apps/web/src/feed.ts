/**
 * Chainlink's US GDP feed on Ethereum: every round, read by `pnpm fetch:evidence` into
 * fixtures/feeds/. The script matched each change to the BEA release it came from. The feed itself
 * names no quarter and no estimate.
 */
import history from "../../../fixtures/feeds/chainlink-us-gdp.json";

export interface FeedRound {
  round: number;
  /** In percent, to one decimal: "4.3". */
  answer: string;
  updated_at: string;
  /**
   * Set when the answer changed: "new quarter", or "revision" of a quarter the feed had already
   * answered.
   */
  change?: string;
  period?: number;
  label?: string;
}

export const FEED: { proxy: string; read_at_block: number; rounds: readonly FeedRound[] } = history;

interface FeedQuarter {
  period?: number;
  /** The answers the feed gave for this quarter, without the rounds that repeated one. */
  answers: FeedRound[];
}

export function feedQuarters(rounds: readonly FeedRound[]): FeedQuarter[] {
  const quarters: FeedQuarter[] = [];
  for (const r of rounds) {
    const current = quarters.at(-1);
    if (!current || r.change === "new quarter") {
      quarters.push({ period: r.period, answers: [r] });
    } else if (r.change === "revision") {
      // The feed's first round has no change to match, so its quarter shows with the first
      // revision.
      current.period ??= r.period;
      current.answers.push(r);
    }
  }
  return quarters;
}
