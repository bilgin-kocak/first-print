import { describe, expect, it } from "vitest";
import {
  type KalshiSeries,
  termsByTrading,
  toKalshiRules,
  toPolymarketRules,
} from "./revision-rules";

const TERMS = "https://terms.test/";
const series = (
  ticker: string,
  category: string,
  terms: string,
  volume_fp: string,
): KalshiSeries => ({ ticker, category, contract_terms_url: `${TERMS}${terms}.pdf`, volume_fp });
const listed = [
  series("RAIN", "Weather", "RAIN", "50.00"),
  series("SOCCER", "Sports", "GAME", "700.25"),
  series("TENNIS", "Sports", "GAME", "100.25"),
  series("SCORE", "Sports", "SCORE", "30.00"),
  series("OLD", "Sports", "OLD", "20.00"),
  series("GOLD", "Commodities", "GOLD", "5.00"),
  series("NEW", "Health", "NEW", "0.00"),
];
const padding = "Scope: these rules shall apply to this contract. ".repeat(8);
const SHARED =
  "Revisions to the Underlying made after Expiration will not be accounted for in determining the Expiration Value.";
const OTHER =
  "Data that is revised past the Expiration time will not be used to determine the Expiration Value of the Contract.";
const texts = (over: Record<string, string | undefined> = {}) =>
  new Map(
    Object.entries({
      GAME: `${padding}${SHARED} Type: event.`,
      RAIN: `${padding}${OTHER}`,
      SCORE: `${padding}${SHARED.replace("made after", "made\n after")}`,
      OLD: undefined,
      ...over,
    }).map(([name, text]) => [`${TERMS}${name}.pdf`, text] as const),
  );
const kalshi = (over?: Record<string, string | undefined>) =>
  toKalshiRules({ url: "k", series: listed }, texts(over));

describe("termsByTrading", () => {
  it("adds up the series that share their terms, the most traded first", () => {
    expect(termsByTrading(listed).slice(0, 3)).toEqual([
      { url: `${TERMS}GAME.pdf`, contracts: 801 },
      { url: `${TERMS}RAIN.pdf`, contracts: 50 },
      { url: `${TERMS}SCORE.pdf`, contracts: 30 },
    ]);
  });

  it("refuses a series without terms or volume", () => {
    expect(() => termsByTrading([{ ...listed[0]!, contract_terms_url: "" }])).toThrow(
      "RAIN has no terms or no volume",
    );
    expect(() => termsByTrading([{ ...listed[0]!, volume_fp: "many" }])).toThrow(
      "RAIN has no terms or no volume",
    );
  });
});

describe("toKalshiRules", () => {
  it("counts the terms that share a sentence, those with their own words, and those without a document", () => {
    expect(kalshi()).toEqual({
      source_url: "k",
      series: 7,
      contracts: 906,
      terms_url: TERMS,
      leave_out: { terms: 3, contracts: 881 },
      read: {
        sentence: SHARED,
        with_it: [
          ["GAME", 801],
          ["SCORE", 30],
        ],
        in_other_words: [{ name: "RAIN", contracts: 50, sentence: OTHER }],
        without: [],
      },
      missing: [["OLD", 20]],
      categories: [
        ["Sports", 851, 831],
        ["Weather", 50, 50],
        ["Commodities", 5, 0],
      ],
    });
  });

  it("says so when terms leave the question open", () => {
    const { read, categories, leave_out } = kalshi({
      RAIN: `${padding}Data may be revised. Corrections made before Expiration count towards the Expiration Value.`,
    });
    expect(read.without).toEqual([["RAIN", 50]]);
    expect(read.in_other_words).toEqual([]);
    expect(leave_out).toEqual({ terms: 2, contracts: 831 });
    expect(categories).toContainEqual(["Weather", 50, 0]);
  });

  it("refuses what it can't read", () => {
    expect(() => kalshi({ RAIN: "Page 1 of 9" })).toThrow("RAIN.pdf has no text to read");
    expect(() => kalshi({ ELSEWHERE: padding })).toThrow("belong to no series");
    expect(() => kalshi({ GAME: padding, RAIN: padding, SCORE: padding })).toThrow(
      "none of the terms",
    );
    const moved = [
      ...listed,
      { ...listed[0]!, contract_terms_url: "https://elsewhere.test/MOVED.pdf", volume_fp: "1.00" },
    ];
    expect(() =>
      toKalshiRules(
        { url: "k", series: moved },
        new Map([...texts(), ["https://elsewhere.test/MOVED.pdf", padding]]),
      ),
    ).toThrow("isn't with the other terms");
  });
});

describe("toPolymarketRules", () => {
  const event = (slug: string, volume: number, description: string, ...markets: string[]) => ({
    slug,
    title: slug.toUpperCase(),
    volume,
    description,
    markets: markets.map((d) => ({ description: d })),
  });
  const FINAL =
    "Revisions to officially declared final scores made after market resolution will not be accounted for in determining the outcome.";
  const FIRST =
    "It resolves on the settlement price at the time it is first published for that trading day, regardless of any later corrections or updates.";
  const WINDOW =
    "Revisions to previously published data points made within this market’s timeframe will be considered.";
  const rules = (...events: ReturnType<typeof event>[]) =>
    toPolymarketRules({ url: "p", from: "2025-12-25", events });

  it("sorts events by the version that counts, and names the largest of each kind", () => {
    const cup = event("cup", 90.6, "Who wins?", `Regular time only.\n\n${FINAL}`);
    const found = rules(
      event("tie", 10, "", FINAL),
      cup,
      event("oil", 40, `${FIRST} Holidays are ignored.`),
      event("strait", 60, WINDOW),
      event("vote", 100, "Who wins the vote?"),
      cup,
    );
    expect(found).toMatchObject({ events: 5, volume_usd: 301, unsorted: [] });
    expect(found.rules).toEqual([
      {
        counts: "what stands when the market is settled",
        events: 2,
        volume_usd: 101,
        example: { slug: "cup", title: "CUP", volume_usd: 91, sentence: FINAL },
      },
      {
        counts: "what stands when the market's time is up",
        events: 1,
        volume_usd: 60,
        example: { slug: "strait", title: "STRAIT", volume_usd: 60, sentence: WINDOW },
      },
      {
        counts: "what is published first",
        events: 1,
        volume_usd: 40,
        example: { slug: "oil", title: "OIL", volume_usd: 40, sentence: FIRST },
      },
    ]);
  });

  it("lists the events that speak of corrections in other words, instead of guessing", () => {
    expect(
      rules(event("odd", 5, "The market may stay open to allow for corrections.")).unsorted,
    ).toEqual(["odd"]);
  });
});
