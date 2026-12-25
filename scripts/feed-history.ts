/**
 * What fixtures/feeds/chainlink-us-gdp.json holds: every round of Chainlink's
 * US GDP growth feed on Ethereum, each matched to the BEA release it came
 * from. A round is a number and a time, so the match goes through BEA's
 * documents in fixtures/bea/. A round that matches none is refused.
 */
import { isoSeconds } from "@first-print/core";
export interface Release {
  file: string;
  period: number;
  label: string;
  /** One decimal, as BEA prints it: "3.4". */
  figure: string;
  released_at: string;
}

export interface FeedRound {
  round: number;
  answer: string;
  updated_at: string;
  /**
   * Why the answer changed: BEA published a new quarter, or revised one the feed had already
   * answered.
   */
  change?: "new quarter" | "revision";
  period?: number;
  label?: string;
}

export interface FeedHistory {
  retrieved_at: string;
  source: string;
  proxy: string;
  description: string;
  read_at_block: number;
  rounds: FeedRound[];
}

/** One eth_call result, as 32-byte words. */
export function words(hex: string): bigint[] {
  if (!/^0x([0-9a-f]{64})+$/.test(hex))
    throw new Error(`not a list of 32-byte words: ${hex.slice(0, 80)}`);
  return hex
    .slice(2)
    .match(/.{64}/g)!
    .map((w) => BigInt(`0x${w}`));
}

/** An ABI string: its offset, its length, its bytes. */
export function abiString(hex: string): string {
  const length = Number(words(hex)[1]);
  return Buffer.from(hex.slice(2 + 128, 2 + 128 + 2 * length), "hex").toString("utf8");
}

/**
 * (roundId, answer, startedAt, updatedAt, answeredInRound) at one decimal, for a feed that never
 * changed its aggregator.
 */
export function decodeRound(hex: string): { round: number; answer: string; updated_at: string } {
  const [id, raw, , updated] = words(hex);
  if (id === undefined || raw === undefined || !updated)
    throw new Error("the feed returned an empty round");
  if (id >> 64n !== 1n)
    throw new Error(
      `round ${id} belongs to aggregator phase ${id >> 64n}: rounds of an earlier phase would be missing`,
    );
  const answer = BigInt.asIntN(256, raw);
  return {
    round: Number(id & 0xffffffffffffffffn),
    answer: (Number(answer) / 10).toFixed(1),
    updated_at: isoSeconds(Number(updated) * 1000),
  };
}

const HOUR = 3_600_000;
const FIRST_OF_QUARTER = ["ADV", "INITIAL"];

export function matchRounds(
  rounds: ReadonlyArray<ReturnType<typeof decodeRound>>,
  releases: readonly Release[],
): FeedRound[] {
  return rounds.map((r, i) => {
    if (r.round !== i + 1) throw new Error(`expected round ${i + 1}, got ${r.round}`);
    if (i === 0 || r.answer === rounds[i - 1]!.answer) return r;
    const at = Date.parse(r.updated_at);
    const source = releases.filter((x) => Date.parse(x.released_at) <= at).at(-1);
    if (!source || at - Date.parse(source.released_at) > HOUR || source.figure !== r.answer) {
      throw new Error(
        `round ${r.round} answered ${r.answer} at ${r.updated_at}: no BEA release within the hour before gives that figure`,
      );
    }
    return {
      ...r,
      change: FIRST_OF_QUARTER.includes(source.label) ? "new quarter" : "revision",
      period: source.period,
      label: source.label,
    };
  });
}
