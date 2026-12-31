/**
 * What fixtures/markets/stellar-demand.json holds: what the Stellar Development Foundation quoted
 * as uses for the Commerce Department's postings, how much government debt has tokens on Stellar by
 * a quarterly report's count, who publishes prediction markets, weather insurance and disaster aid
 * for Stellar on GitHub, and what Chainlink's feeds there give. Every number is read out of its
 * source. Refuses sources that don't say it.
 */
import { htmlToText } from "@first-print/core/extract-html";
import { sentence } from "./market-evidence";

/** Public repositories on GitHub that say they are one kind of project on Stellar. */
export interface Publishers {
  source_urls: string[];
  /** Whose they are. Accounts with the same project count as one. */
  accounts: number;
  /** The accounts that pushed to one of theirs since that day. */
  active: { since: string; accounts: number };
  repositories: string[];
}

export interface StellarDemand {
  retrieved_at: string;
  /**
   * The foundation's post on Commerce's first posting. The two sentences on uses are its quotation
   * of Cointelegraph.
   */
  postings: { source_url: string; date: string; available: string; uses: string; also: string };
  /** Tokens on Stellar for government debt when the quarter closed. */
  debt: {
    source_url: string;
    sha256: string;
    quarter: string;
    us: { quote: string; usd_millions: number };
    other: { quote: string; usd_millions: number };
  };
  /** Prediction markets. */
  builders: Publishers;
  /** Insurance against the weather or for crops, and aid after disasters. */
  relief: Publishers;
  /** Chainlink's feeds on Stellar's mainnet, by the foundation's guide to them. */
  feeds: {
    source_url: string;
    date: string;
    quote: string;
    listed: { feed: string; kind: string }[];
    /** The foundation's post of the day they went live. */
    launch: { source_url: string; date: string; quote: string };
  };
}

interface Page {
  url: string;
  html: string;
}

/** What GitHub's search says of a repository. */
export interface Repository {
  name: string;
  full_name: string;
  description: string | null;
  topics: string[];
  fork: boolean;
  pushed_at: string;
}

/** A search, with all it found. */
export interface Search {
  url: string;
  items: Repository[];
}

export interface DemandSources {
  post: Page;
  report: { url: string; sha256: string; text: string };
  searches: { markets: readonly Search[]; relief: readonly Search[] };
  guide: Page;
  launch: Page;
}

const CITED = [
  "prediction markets for macroeconomic developments",
  "tokenized government bonds",
] as const;

/** "$1.12 billion" or "$319 million", in millions. */
function amount(quote: string, re: RegExp): number {
  const [, figure, unit] = re.exec(quote) ?? [];
  if (!figure || !unit) throw new Error(`"${quote}" doesn't read as expected`);
  return Math.round(Number(figure) * (unit === "billion" ? 1000 : 1));
}

/** The day a post on stellar.org gives as its own. */
function published({ url, html }: Page): string {
  const day = /<time[^>]*\bdatetime="(\d{4}-\d{2}-\d{2})T/i.exec(html)?.[1];
  if (!day) throw new Error(`${url} has no date`);
  return day;
}

/** What the searches find although it isn't a prediction market on Stellar of its own. */
const NO_MARKET = new Set([
  "Abba073/tholos-main-Soroban", // an oracle
  "Artem1981777/CronusCapital", // an oracle on Arc
  "ffffffffhugfadil/blind-oracle-stellar", // proofs
  "Forcechelocate/hntwtj", // a copy of Polaris
  "jbeloved700/soroban-playground", // an editor
  "lolandriley-wq/veridex-backend", // fraud detection
  "smokeylenz1-commits/stellar-nintendo-crest", // a copy of iPredict
  "VladimirRadev/Stellargon", // a market on Sepolia
]);

/** The same for weather insurance and disaster aid. */
const NO_RELIEF = new Set([
  "arcVaishali/stellar-vision", // not on Stellar
  "dennisgtz/SHAMBACHAIN", // credit histories
  "Eniolarh/CareBridge", // hospital bills
  "Paranoa-dev/cascade-network", // extensions of a payment platform
  "vicistar-star/coverchain", // insurance for informal workers
]);

/** All that a repository on Stellar says about itself. A film script says every word there is. */
function saysOfStellar(r: Repository): string | undefined {
  const { description, topics } = r;
  const says = [r.name.replace(/[-_]/g, " "), description ?? "", ...topics].join(" ");
  return !r.fork && says.length < 1_000 && /\b(?:stellar|soroban)/i.test(says) ? says : undefined;
}

export function isStellarMarket(r: Repository): boolean {
  const says = saysOfStellar(r);
  return !!says && !NO_MARKET.has(r.full_name) && /\bprediction[- ]markets?\b/i.test(says);
}

/** Insurance against the weather or for crops, or aid after a disaster. */
export function isStellarRelief(r: Repository): boolean {
  const says = saysOfStellar(r);
  if (!says || NO_RELIEF.has(r.full_name)) return false;
  const insures =
    /insurance\b/i.test(says) &&
    /\b(?:crops?|weather|climate|rainfall|droughts?|floods?|farmers?|disasters?)\b/i.test(says);
  const helps =
    /\b(?:humanitarian|disasters?|catastrophe)\b/i.test(says) &&
    /\b(?:relief|aid|cash|funds?|payments?)\b/i.test(says);
  return insures || helps;
}

const owner = (r: Repository) => r.full_name.split("/")[0]!.toLowerCase();
/** A copy that was downloaded and published again often keeps the branch in its name. */
const project = (r: Repository) => r.name.toLowerCase().replace(/-(?:main|master)$/, "");

/** Of one account, or one project in two accounts, by its name or its description. */
const alike = (a: Repository, b: Repository) =>
  owner(a) === owner(b) ||
  project(a) === project(b) ||
  (!!a.description && a.description === b.description);

const byPublisher = (repositories: Repository[]) =>
  repositories.reduce<Repository[][]>((groups, r) => {
    const same = groups.filter((g) => g.some((other) => alike(r, other)));
    return [...groups.filter((g) => !same.includes(g)), [...same.flat(), r]];
  }, []);

function toPublishers(
  searches: readonly Search[],
  is: (r: Repository) => boolean,
  retrievedAt: string,
): Publishers {
  const found = new Map(searches.flatMap((s) => s.items).map((r) => [r.full_name, r]));
  const theirs = [...found.values()].filter(is);
  if (!theirs.length)
    throw new Error(`${searches.map((s) => s.url).join(" and ")} found nothing on Stellar`);
  const publishers = byPublisher(theirs);
  const since = `${retrievedAt.slice(0, 7)}-01`;
  const active = publishers.filter((of) => of.some((r) => r.pushed_at >= since));
  return {
    source_urls: searches.map((s) => s.url),
    accounts: publishers.length,
    active: { since, accounts: active.length },
    repositories: theirs
      .map((r) => r.full_name)
      .sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" })),
  };
}

/** What a feed on that list can price. An official statistic would be a kind of its own. */
const PRICES = ["Crypto", "Stablecoin", "Commodity (gold)", "RWA"];
const COUNTS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];

export function toFeeds(guide: Page, launch: Page): StellarDemand["feeds"] {
  const quote = sentence(htmlToText(guide.html), "Data Feeds on Stellar mainnet cover");
  const tables = guide.html.match(/<table\b[\s\S]*?<\/table>/gi) ?? [];
  const cells = (row: string) =>
    [...row.matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) => htmlToText(c[1]!).trim());
  const lists = tables
    .map((t) => [...t.matchAll(/<tr\b[\s\S]*?<\/tr>/gi)].map((row) => cells(row[0])))
    .filter(([head]) => head?.[0] === "Feed" && head[1] === "Asset class");
  if (lists.length !== 1) throw new Error(`${guide.url} should have one list of feeds`);
  const listed = lists[0]!.slice(1).map(([feed = "", kind = ""]) => ({ feed, kind }));
  const other = listed.find((f) => !PRICES.includes(f.kind));
  if (other) throw new Error(`${other.feed} on ${guide.url} is a feed of another kind`);
  const said = /cover (\w+) assets at the time of writing, all priced against USD\b/.exec(
    quote,
  )?.[1];
  if (!said || said !== COUNTS[listed.length])
    throw new Error(`${guide.url} lists ${listed.length} feeds and says "${quote}"`);
  const launched = sentence(htmlToText(launch.html), "With Chainlink’s Data Feeds");
  if (!launched.includes("prediction markets")) throw new Error(`${launch.url} names other uses`);
  return {
    source_url: guide.url,
    date: published(guide),
    quote,
    listed,
    launch: { source_url: launch.url, date: published(launch), quote: launched },
  };
}

export function toStellarDemand(
  { post, report, searches, guide, launch }: DemandSources,
  retrievedAt: string,
): StellarDemand {
  const day = published(post);
  // Without the closing mark of a quotation, its last sentence ends where the next one starts.
  const text = htmlToText(post.html).replaceAll(".”", ".");
  const uses = sentence(text, "These include automated trading strategies");
  const also = sentence(text, "Stablecoins, tokenized government bonds,");
  if (!uses.includes(CITED[0]) || !also.includes(CITED[1]))
    throw new Error(`${post.url} names other uses`);

  // The report breaks "non-US" at its hyphen.
  const flat = report.text.replace(/\bnon-\s+US\b/g, "non-US");
  const quarter = /\b(Q[1-4] 20\d\d) QUARTERLY REPORT\b/.exec(flat.replace(/\s+/g, " "))?.[1];
  if (!quarter) throw new Error(`${report.url} doesn't say which quarter it covers`);
  const us = sentence(flat, "At quarter close, active strategies were");
  const other = sentence(flat, "Private credit stood at");
  return {
    retrieved_at: retrievedAt,
    postings: {
      source_url: post.url,
      date: day,
      available: sentence(text, "Having this data onchain"),
      uses,
      also,
    },
    debt: {
      source_url: report.url,
      sha256: report.sha256,
      quarter,
      us: {
        quote: us,
        usd_millions: amount(us, /\bUS Treasury debt at \$(\d+(?:\.\d+)?) (million|billion)\b/),
      },
      other: {
        quote: other,
        usd_millions: amount(
          other,
          /\bnon-US government debt held \$(\d+(?:\.\d+)?) (million|billion)\b/,
        ),
      },
    },
    builders: toPublishers(searches.markets, isStellarMarket, retrievedAt),
    relief: toPublishers(searches.relief, isStellarRelief, retrievedAt),
    feeds: toFeeds(guide, launch),
  };
}
