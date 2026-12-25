import { describe, expect, it } from "vitest";
import { type Release, abiString, decodeRound, matchRounds, words } from "./feed-history";

const word = (n: bigint) => BigInt.asUintN(256, n).toString(16).padStart(64, "0");
const reply = (round: bigint, answer: bigint, updated: bigint, phase = 1n) =>
  `0x${[(phase << 64n) | round, answer, updated, updated, (phase << 64n) | round].map(word).join("")}`;

describe("reading the feed", () => {
  it("decodes a round, also a negative one", () => {
    expect(decodeRound(reply(20n, 43n, 1795613543n))).toEqual({
      round: 20,
      answer: "4.3",
      updated_at: "2026-11-25T13:32:23Z",
    });
    expect(decodeRound(reply(1n, -3n, 1795613543n)).answer).toBe("-0.3");
  });

  it("refuses an empty round, another aggregator phase and replies that aren't words", () => {
    expect(() => decodeRound(reply(1n, 0n, 0n))).toThrow(/empty round/);
    expect(() => decodeRound(reply(1n, 34n, 5n, 2n))).toThrow(/phase 2/);
    expect(() => words("0x1234")).toThrow(/32-byte words/);
  });

  it("decodes an ABI string", () => {
    const text = Buffer.from("Real GDP — %", "utf8");
    expect(
      abiString(
        `0x${word(32n)}${word(BigInt(text.length))}${text.toString("hex").padEnd(64, "0")}`,
      ),
    ).toBe("Real GDP — %");
  });
});

describe("matchRounds", () => {
  const release = (
    label: string,
    period: number,
    figure: string,
    released_at: string,
  ): Release => ({ file: `${label}.pdf`, label, period, figure, released_at });
  const releases = [
    release("THIRD", 20262, "2.2", "2026-09-30T12:30:00Z"),
    release("ADV", 20263, "3.4", "2026-10-29T12:30:00Z"),
    release("SECOND", 20263, "4.3", "2026-11-25T13:30:00Z"),
  ];
  const rounds = [
    { round: 1, answer: "2.2", updated_at: "2026-09-30T12:33:23Z" },
    { round: 2, answer: "3.4", updated_at: "2026-10-29T12:33:11Z" },
    { round: 3, answer: "3.4", updated_at: "2026-11-20T12:33:11Z" },
    { round: 4, answer: "4.3", updated_at: "2026-11-25T13:32:23Z" },
  ];

  it("tells a new quarter from a revision and from a repeat", () => {
    const [first, adv, repeat, second] = matchRounds(rounds, releases);
    expect(first).toEqual(rounds[0]);
    expect(adv).toMatchObject({ change: "new quarter", period: 20263, label: "ADV" });
    expect(repeat).toEqual(rounds[2]);
    expect(second).toMatchObject({ change: "revision", period: 20263, label: "SECOND" });
  });

  it("refuses a change that no BEA release explains", () => {
    const wrong = (i: number, more: object) =>
      rounds.map((r, j) => (i === j ? { ...r, ...more } : r));
    expect(() => matchRounds(wrong(1, { answer: "3.5" }), releases)).toThrow(
      /round 2 answered 3.5/,
    );
    expect(() => matchRounds(wrong(1, { updated_at: "2026-10-29T14:00:00Z" }), releases)).toThrow(
      /no BEA release within the hour/,
    );
    expect(() => matchRounds(rounds.slice(1), releases)).toThrow(/expected round 1/);
  });
});
