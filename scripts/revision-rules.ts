/**
 * What fixtures/markets/revision-rules.json holds: the sentences by which Kalshi's contract terms
 * and Polymarket's rules deal with a result that is corrected later, and how much has been traded
 * under them. Refuses sources that don't read as expected.
 */
import type { PolymarketEvent } from "./market-evidence";

/** One of the series that Kalshi's API lists. */
export interface KalshiSeries {
  ticker: string;
  category: string;
  contract_terms_url: string;
  /** Contracts traded in all its markets so far. */
  volume_fp: string;
}

export interface RevisionRules {
  retrieved_at: string;
  kalshi: {
    source_url: string;
    /** Every series the API lists, and the contracts traded in them. */
    series: number;
    contracts: number;
    /** Where the contract terms are: `<terms_url><name>.pdf`. */
    terms_url: string;
    /**
     * Of the terms that were read, those that leave out later revisions, and the contracts traded
     * under them.
     */
    leave_out: { terms: number; contracts: number };
    /**
     * The terms that more is traded under than under any others. Each list holds [name, contracts
     * traded under it].
     */
    read: {
      /** The sentence that most of them share, and the terms that have it word for word. */
      sentence: string;
      with_it: Array<[string, number]>;
      /** Terms that say it in other words. */
      in_other_words: Array<{ name: string; contracts: number; sentence: string }>;
      without: Array<[string, number]>;
    };
    /** Listed, but the address answers without a document. */
    missing: Array<[string, number]>;
    /** [category, contracts traded in it, how many of them under terms with such a sentence] */
    categories: Array<[string, number, number]>;
  };
  polymarket: {
    source_url: string;
    /** The most traded events that ended after `from`. */
    from: string;
    events: number;
    volume_usd: number;
    /**
     * What the events with a sentence on later corrections let count, each with its most traded
     * event.
     */
    rules: Array<{
      counts: Counts;
      events: number;
      volume_usd: number;
      example: { slug: string; title: string; volume_usd: number; sentence: string };
    }>;
    /** Events that mention a revision or correction in another way. */
    unsorted: string[];
  };
}

/** A sentence that leaves out what is revised once the contract has ended. */
const LEAVES_OUT =
  /[^.]*\brevis(?:ions?|ed)\b[^.]*\b(?:after|past)\b[^.]*\bwill not be (?:considered|accounted for|used)\b[^.]*\bExpiration Value\b[^.]*\./i;

const RULES = {
  "what is published first":
    /[^.]*\bat the time it is first published\b[^.]*\bregardless of any later corrections or updates\./i,
  "what stands when the market's time is up":
    /[^.]*\bRevisions to previously published data points made within this market’s timeframe will be considered\./i,
  "what stands when the market is settled":
    /[^.]*\bRevisions to [^.]* made after market resolution will not be accounted for\b[^.]*\./i,
} as const;
/** Which version a rule on later corrections lets count. */
export type Counts = keyof typeof RULES;
const MENTIONS = /\b(?:revis(?:ions?|ed)|correct(?:ions?|ed))\b/i;

const flat = (text: string) => text.replace(/\s+/g, " ");
const sum = <T>(xs: readonly T[], of: (x: T) => number) =>
  Math.round(xs.reduce((t, x) => t + of(x), 0));

/**
 * The terms that the series link to, with the contracts traded under each, the most traded first.
 */
export function termsByTrading(
  series: readonly KalshiSeries[],
): Array<{ url: string; contracts: number }> {
  const traded = new Map<string, number>();
  for (const s of series) {
    const contracts = Number(s.volume_fp);
    if (!s.contract_terms_url || !Number.isFinite(contracts))
      throw new Error(`${s.ticker} has no terms or no volume`);
    traded.set(s.contract_terms_url, (traded.get(s.contract_terms_url) ?? 0) + contracts);
  }
  return [...traded]
    .map(([url, contracts]) => ({ url, contracts: Math.round(contracts) }))
    .sort((a, b) => b.contracts - a.contracts);
}

/**
 * `texts` holds the terms that were asked for, by address. The value is undefined where the address
 * has no document.
 */
export function toKalshiRules(
  from: { url: string; series: readonly KalshiSeries[] },
  texts: ReadonlyMap<string, string | undefined>,
): RevisionRules["kalshi"] {
  const named = termsByTrading(from.series).filter((t) => texts.has(t.url));
  if (named.length !== texts.size) throw new Error("some of the terms belong to no series");
  const base = named[0]?.url.replace(/[^/]*$/, "") ?? "";
  const found = named.map(({ url, contracts }) => {
    const text = texts.get(url);
    if (!url.startsWith(base) || !url.endsWith(".pdf"))
      throw new Error(`${url} isn't with the other terms`);
    // A scan has pages without text. Nothing says what it leaves out.
    if (text !== undefined && text.length < 300) throw new Error(`${url} has no text to read`);
    return {
      url,
      name: url.slice(base.length, -".pdf".length),
      contracts,
      text,
      sentence: text && LEAVES_OUT.exec(flat(text))?.[0].trim(),
    };
  });

  const uses = new Map<string, number>();
  for (const { sentence } of found) if (sentence) uses.set(sentence, (uses.get(sentence) ?? 0) + 1);
  const [sentence] = [...uses].sort((a, b) => b[1] - a[1])[0] ?? [];
  if (!sentence) throw new Error("none of the terms has a sentence on later revisions");
  const pair = (t: { name: string; contracts: number }): [string, number] => [t.name, t.contracts];

  const covered = new Set(found.flatMap((t) => (t.sentence ? [t.url] : [])));
  const categories = [...new Set(from.series.map((s) => s.category))].map(
    (category): [string, number, number] => {
      const own = from.series.filter((s) => s.category === category);
      const volume = (s: KalshiSeries) => Number(s.volume_fp);
      return [
        category,
        sum(own, volume),
        sum(
          own.filter((s) => covered.has(s.contract_terms_url)),
          volume,
        ),
      ];
    },
  );
  return {
    source_url: from.url,
    series: from.series.length,
    contracts: sum(from.series, (s) => Number(s.volume_fp)),
    terms_url: base,
    leave_out: {
      terms: covered.size,
      contracts: sum(found, (t) => (t.sentence ? t.contracts : 0)),
    },
    read: {
      sentence,
      with_it: found.filter((t) => t.sentence === sentence).map(pair),
      in_other_words: found.flatMap((t) =>
        t.sentence && t.sentence !== sentence
          ? [{ name: t.name, contracts: t.contracts, sentence: t.sentence }]
          : [],
      ),
      without: found.filter((t) => t.text !== undefined && !t.sentence).map(pair),
    },
    missing: found.filter((t) => t.text === undefined).map(pair),
    categories: categories.filter(([, contracts]) => contracts > 0).sort((a, b) => b[1] - a[1]),
  };
}

type RuledEvent = Pick<PolymarketEvent, "slug" | "title" | "description" | "volume"> & {
  markets: Array<{ description?: string }>;
};

/** Every event counts once, under the first rule that fits. */
export function toPolymarketRules(source: {
  url: string;
  from: string;
  events: readonly RuledEvent[];
}): RevisionRules["polymarket"] {
  const events = [...new Map(source.events.map((e) => [e.slug, e])).values()].sort(
    (a, b) => b.volume - a.volume,
  );
  const unsorted: string[] = [];
  const under = new Map<Counts, Array<{ event: RuledEvent; sentence: string }>>();
  for (const event of events) {
    const text = [event.description, ...event.markets.map((m) => m.description ?? "")]
      .map(flat)
      .join("\n");
    const counts = (Object.keys(RULES) as Counts[]).find((k) => RULES[k].test(text));
    if (counts)
      under.set(counts, [
        ...(under.get(counts) ?? []),
        { event, sentence: RULES[counts].exec(text)![0].trim() },
      ]);
    else if (MENTIONS.test(text)) unsorted.push(event.slug);
  }
  return {
    source_url: source.url,
    from: source.from,
    events: events.length,
    volume_usd: sum(events, (e) => e.volume),
    rules: [...under]
      .map(([counts, all]) => {
        const { event, sentence } = all[0]!;
        const example = {
          slug: event.slug,
          title: event.title,
          volume_usd: Math.round(event.volume),
          sentence,
        };
        return { counts, events: all.length, volume_usd: sum(all, (x) => x.event.volume), example };
      })
      .sort((a, b) => b.volume_usd - a.volume_usd),
    unsorted,
  };
}
