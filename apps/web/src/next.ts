/**
 * The markets on figures that aren't out yet, and the visitor's account on them
 * (PLAN C33). The browser makes the account at the first bet and keeps it,
 * because the payout comes weeks later. Testnet only, so its key is worth
 * nothing.
 */
import type { Market, Position, Side } from "@first-print/bindings/market";
import { payout } from "@first-print/chain/payout";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import openQuestions from "../../../fixtures/markets/kalshi-open-questions.json";
import schedule from "../../../fixtures/schedule/next.json";
import type { Deployment, MarketRecord } from "./data";
import { FIGURES, type Figure } from "./figures";
import { LABEL_NAMES, xlm } from "./format";
import { verdictOf } from "./question";

/** What one press of a button bets: 10 test XLM. */
export const BET = 100_000_000n;

/** One market of a pair: the version it waits for, and when that version is due. */
export interface Contest {
  record: MarketRecord;
  /** "First print" or the name of the later estimate. */
  version: string;
  releasedAt: string;
}

/** One question under two rules. */
export interface Pair {
  figure: Figure;
  period: number;
  question: string;
  /** The same for both, a minute before the first print is out. Unix seconds. */
  closesAt: number;
  contests: readonly [Contest, Contest];
  /** Kalshi's market on the same question. Its rule names the first version only. */
  kalshi?: string;
}

const waitsFor = (m: MarketRecord, r: { series: string; period: number }) =>
  m.series === r.series && m.period === r.period;

/** True for the markets this section shows, so that the list of finished ones leaves them out. */
export const isNext = (m: MarketRecord) => schedule.releases.some((r) => waitsFor(m, r));

/** The pairs of `d`, by date of the first figure. */
export function nextPairs(d: Deployment): Pair[] {
  const pairs: Pair[] = [];
  for (const figure of FIGURES) {
    const [first, later] = schedule.releases.filter((r) => r.series === figure.series.id);
    if (!first || !later) continue;
    const markets = d.markets.filter((m) => waitsFor(m, first));
    const onFirst = markets.find((m) => m.policy === "FirstPrint");
    const onLater = markets.find((m) => m.policy === `Label(${later.label})`);
    if (!onFirst || !onLater) continue;
    pairs.push({
      figure,
      period: first.period,
      question: onFirst.question,
      closesAt: onFirst.betting_closes_at,
      contests: [
        { record: onFirst, version: "First print", releasedAt: first.released_at },
        {
          record: onLater,
          version: LABEL_NAMES[later.label] ?? later.label,
          releasedAt: later.released_at,
        },
      ],
      kalshi: openQuestions.questions.find(
        (q) => Date.parse(q.closes_at) / 1000 === onFirst.betting_closes_at,
      )?.source_url,
    });
  }
  return pairs.sort((a, b) => a.closesAt - b.closesAt);
}

/**
 * The pair to open with: the first that still takes bets, or else the one whose next figure is due
 * first. `now` in unix seconds.
 */
export function startWith(pairs: readonly Pair[], now: number): number {
  const open = pairs.findIndex((p) => now < p.closesAt);
  if (open >= 0) return open;
  const due = pairs.map((p) =>
    Math.min(...p.contests.map((c) => Date.parse(c.releasedAt) / 1000).filter((t) => t > now)),
  );
  return Math.max(0, due.indexOf(Math.min(...due)));
}

/**
 * What a link to this section can promise: bets, markets that take none any more, or nothing at
 * all.
 */
export function betting(d: Deployment | undefined, now: bigint): "open" | "closed" | undefined {
  const pairs = d ? nextPairs(d) : [];
  if (pairs.length === 0) return undefined;
  return pairs.some((p) => Number(now) < p.closesAt) ? "open" : "closed";
}

/**
 * What `amount` more on `side` pays if that side wins and nobody else bets: the contract's own
 * division, rounded down.
 */
export function pays(
  m: Pick<Market, "yes_pool" | "no_pool">,
  side: Side["tag"],
  amount = BET,
): bigint {
  const own = (side === "Yes" ? m.yes_pool : m.no_pool) + amount;
  return (amount * (m.yes_pool + m.no_pool + amount)) / own;
}

/** The part of the pool on YES, in percent. */
export function chance(m: Pick<Market, "yes_pool" | "no_pool">): number {
  const total = m.yes_pool + m.no_pool;
  return total === 0n ? 50 : Number((m.yes_pool * 1000n) / total) / 10;
}

/**
 * What visitors have staked in both markets: the pools without the first bets, which are ours.
 * `seen` has the markets by id.
 */
export function fromVisitors(
  pair: Pair,
  seen: Readonly<Record<number, { market?: Market }>>,
): bigint {
  return pair.contests.reduce((sum, { record }) => {
    const m = seen[record.id]?.market;
    const ours = record.bets.reduce((s, b) => s + BigInt(b.amount), 0n);
    return m ? sum + m.yes_pool + m.no_pool - ours : sum;
  }, 0n);
}

/** What it can still collect. */
export const owed = (m: Market, p: Position): bigint => (p.claimed ? 0n : payout(m, p));

/** XLM with one decimal, rounded down: "18.3". */
export const about = (stroops: bigint): string => xlm((stroops / 1_000_000n) * 1_000_000n);

/** What an account has in a market or, once that has settled, what became of it. */
export function holding(p: Position | undefined, m?: Market): string {
  const parts = [
    p?.yes ? `${xlm(p.yes)} XLM on YES` : "",
    p?.no ? `${xlm(p.no)} XLM on NO` : "",
  ].filter(Boolean);
  if (!p || parts.length === 0) return "";
  const bets = parts.join(" and ");
  const is = m && verdictOf(m);
  if (!m || is === "WAIT") return `You have ${bets}.`;
  if (p.claimed) return `You collected ${about(payout(m, p))} XLM.`;
  return is === "VOID"
    ? `You had ${bets}. Everyone gets their stake back.`
    : `You had ${bets}, and ${is} won.`;
}

/** What the two bars say together, from the percentages as shown. */
export function gap(first: number, later: number, version: string): string {
  const [a, b] = [Math.round(first), Math.round(later)];
  const name = version.toLowerCase();
  if (a === b)
    return `Both versions stand at ${a}% YES. With real money, a gap between the bars would be the market’s forecast of the revision.`;
  const points = Math.abs(a - b);
  return `YES stands at ${a}% on the first print and ${b}% on the ${name}. With real money, that gap of ${points} ${points === 1 ? "point" : "points"} would be the market’s forecast of the revision.`;
}

const KEY = "first-print/testnet-account";
const LINK = "#account=";
const accountOf = (secret: string) =>
  StrKey.isValidEd25519SecretSeed(secret) ? Keypair.fromSecret(secret) : undefined;

/** Whether an address links to an account. */
export const linksAccount = (hash: string) => hash.startsWith(LINK);

/** A browser can refuse to store anything. Then the account lasts as long as the tab. */
function storage<T>(run: (s: Storage) => T): T | undefined {
  try {
    return run(window.localStorage);
  } catch {
    return undefined;
  }
}

/** The account this browser keeps. */
export const keptAccount = (): Keypair | undefined =>
  accountOf(storage((s) => s.getItem(KEY)) ?? "");

/**
 * The visitor's account. One that the page's address links to is used instead, and is kept only if
 * there was none.
 */
export function openAccount(): Keypair | undefined {
  const { hash } = window.location;
  const linked = linksAccount(hash) ? accountOf(hash.slice(LINK.length)) : undefined;
  const own = keptAccount();
  if (linked && !own) keepAccount(linked);
  return linked ?? own;
}

/** Stores the account, if the browser lets it. */
export function keepAccount(kp: Keypair): void {
  storage((s) => s.setItem(KEY, kp.secret()));
}

/** A link that opens this account on another device. The part after # is never sent to a server. */
export const accountLink = (kp: Keypair) =>
  `${window.location.origin}${window.location.pathname}${LINK}${kp.secret()}`;
