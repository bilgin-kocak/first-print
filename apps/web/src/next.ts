/**
 * The markets on figures that aren't out yet, and the visitor's account on them
 * (PLAN C33). The browser makes the account at the first bet and keeps it,
 * because the payout comes weeks later. Testnet only, so its key is worth
 * nothing.
 */
import type { Market, Position, Side } from "@first-print/bindings/market";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import openQuestions from "../../../fixtures/markets/kalshi-open-questions.json";
import schedule from "../../../fixtures/schedule/next.json";
import { LABEL_NAMES, type Deployment, type MarketRecord } from "./data";
import { FIGURES, type Figure } from "./figures";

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

const waitsFor = (m: MarketRecord, r: { series: string; period: number }) => m.series === r.series && m.period === r.period;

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
        { record: onLater, version: LABEL_NAMES[later.label] ?? later.label, releasedAt: later.released_at },
      ],
      kalshi: openQuestions.questions.find((q) => Date.parse(q.closes_at) / 1000 === onFirst.betting_closes_at)?.source_url,
    });
  }
  return pairs.sort((a, b) => a.closesAt - b.closesAt);
}

/** What `amount` more on `side` pays if that side wins and nobody else bets: the contract's own division, rounded down. */
export function pays(m: Pick<Market, "yes_pool" | "no_pool">, side: Side["tag"], amount = BET): bigint {
  const own = (side === "Yes" ? m.yes_pool : m.no_pool) + amount;
  return (amount * (m.yes_pool + m.no_pool + amount)) / own;
}

/** The part of the pool on YES, in percent. */
export function chance(m: Pick<Market, "yes_pool" | "no_pool">): number {
  const total = m.yes_pool + m.no_pool;
  return total === 0n ? 50 : Number((m.yes_pool * 1000n) / total) / 10;
}

/** What a settled market still owes this position. */
export function owed(m: Market, p: Position): bigint {
  if (p.claimed) return 0n;
  if (m.state.tag === "Void") return p.yes + p.no;
  if (m.state.tag !== "Resolved") return 0n;
  const [won, pool] = m.state.values[0].tag === "Yes" ? [p.yes, m.yes_pool] : [p.no, m.no_pool];
  return pool === 0n ? 0n : (won * (m.yes_pool + m.no_pool)) / pool;
}

const KEY = "first-print/testnet-account";
const LINK = "#account=";

/** The account in this page's address, if someone opened a link to one. */
export function linkedAccount(hash = window.location.hash): Keypair | undefined {
  const secret = hash.startsWith(LINK) ? hash.slice(LINK.length) : "";
  return StrKey.isValidEd25519SecretSeed(secret) ? Keypair.fromSecret(secret) : undefined;
}

/** A browser can refuse to store anything. Then the account lasts as long as the tab. */
function storage<T>(use: (s: Storage) => T): T | undefined {
  try {
    return use(window.localStorage);
  } catch {
    return undefined;
  }
}

/** The account the browser keeps. A linked one is used instead, and is kept only if there was none. */
export function openAccount(): Keypair | undefined {
  const linked = linkedAccount();
  const kept = storage((s) => s.getItem(KEY)) ?? "";
  const own = StrKey.isValidEd25519SecretSeed(kept) ? Keypair.fromSecret(kept) : undefined;
  if (linked && !own) keepAccount(linked);
  return linked ?? own;
}

/** Stores the account and says whether the browser did. */
export function keepAccount(kp: Keypair): boolean {
  return (
    storage((s) => {
      s.setItem(KEY, kp.secret());
      return true;
    }) ?? false
  );
}

/** A link that opens this account on another device. The part after # is never sent to a server. */
export const accountLink = (kp: Keypair) => `${window.location.origin}${window.location.pathname}${LINK}${kp.secret()}`;
