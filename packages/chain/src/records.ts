/**
 * What a deployment file holds (deployments/*.json), and how to read the parts
 * that are stored as text. The scripts write these files and the web app
 * bundles them, so nothing here may need Node.
 */
import type { Policy } from "@first-print/bindings/oracle";
import type { TxRecord } from "./tx";

/** One version of a figure, whether or not it exists. */
export interface VersionKey {
  series: string;
  period: number;
  label: string;
}

/** Whether a record is of this version. */
export const isVersion = (v: VersionKey) => (x: VersionKey) =>
  x.series === v.series && x.period === v.period && x.label === v.label;

/** "US_REAL_GDP_SAAR 20263 SECOND" */
export const versionName = (v: VersionKey) => `${v.series} ${v.period} ${v.label}`;

export interface VintageRecord extends VersionKey {
  attempt: number;
  value: string;
  released_at: number;
  doc_sha256: string;
  tier: "GovAnchored" | "AttestedOnly";
  commerce_tx?: string;
  source_url?: string;
  propose_tx: string;
  /** The transaction that threw it out after a challenge. */
  voided_tx?: string;
}

export interface MarketRecord {
  name: string;
  id: number;
  question: string;
  series: string;
  period: number;
  policy: string;
  cmp: string;
  threshold: string;
  betting_closes_at: number;
  resolve_by: number;
  create_tx: string;
  bets: Array<{ role: string; side: "Yes" | "No"; amount: string; tx: string }>;
  /**
   * The contract's own state and answer as JSON: `settledOutcome` and `settledAnswer` read them.
   * `tx` is absent when the network had forgotten the transaction before a run of ours looked:
   * anyone may settle a market.
   */
  settle?: { state: string; answer: string; tx?: string };
  /** `tx` is absent when its answer got lost and the network had forgotten it by the next try. */
  claims: Array<{ role: string; amount: string; tx?: string }>;
}

/**
 * A version that will never come, as the admin told the oracle. `tx` is absent when its answer got
 * lost and the network had forgotten it by the next try.
 */
export interface SkipRecord extends VersionKey {
  tx?: string;
}

/** A GDP-linked note (examples/note): its own contract, funded by the issuer, paid once. */
export interface NoteRecord {
  name: string;
  id: string;
  series: string;
  period: number;
  policy: string;
  base_bps: number;
  cap_bps: number;
  principal: string;
  fallback_at: number;
  issue_tx: string;
  /** The oracle's answer, the coupon it gave and what the holder received. */
  pay?: {
    answer: { label: string; value: string };
    coupon_bps: number;
    amount: string;
    tx: string;
  };
}

/** A swap on a revision (examples/swap): funded by both sides, settled once. */
export interface SwapRecord {
  name: string;
  /** Its number in the swap contract, `contracts.swap`. */
  id: number;
  series: string;
  period: number;
  from: string;
  to: string;
  /** Roles in `accounts`. */
  long: string;
  short: string;
  notional: string;
  cap_bps: number;
  fallback_at: number;
  open_tx: string;
  /** Both answers, how far they are apart, and what the long side gained (negative: lost). */
  settle?: {
    from: { label: string; value: string };
    to: { label: string; value: string };
    revision_bps: number;
    amount: string;
    tx: string;
  };
}

/** An offer of cover against a revision (examples/cover): sold at a fixed price, settled once. */
/** How an offer of cover can stand: still open, or settled in one of three ways. */
export type CoverOutcome = "Open" | "Stood" | "Changed" | "Refund";

export interface CoverRecord {
  name: string;
  /** Its number in the cover contract, `contracts.cover`. */
  id: number;
  /** The question whose answer is covered. */
  question: string;
  series: string;
  period: number;
  cmp: string;
  threshold: string;
  scale: number;
  /** The version the answer was paid on, and the ones that can change it. */
  paid_on: string;
  later: string[];
  /** Roles in `accounts`. */
  writer: string;
  limit: string;
  price_bps: number;
  sales_close_at: number;
  fallback_at: number;
  open_tx: string;
  /**
   * What our own accounts bought. Visitors' purchases are only on chain. Here and below, `tx` is
   * absent when its answer got lost and the next run could no longer tell which one it was.
   */
  bought: Array<{ role: string; amount: string; premium: string; tx?: string }>;
  /** How it ended, and what all of its buyers together had bought and paid for it. */
  settle?: { outcome: CoverOutcome; sold?: string; premiums?: string; tx?: string };
  /** What the settled offer paid to our own accounts. */
  paid: Array<{ role: string; amount: string; tx?: string }>;
}

/**
 * Aid in parts (examples/aid): a fund pays it in, and each part goes to the people or back to the
 * fund on the official figures that it names.
 */
export interface AidRecord {
  name: string;
  /** Its number in the aid contract, `contracts.aid`. */
  id: number;
  /** The contract that it asks for the figures, if that isn't the oracle itself but a witness. */
  source?: string;
  series: string;
  period: number;
  cmp: string;
  scale: number;
  parts: Array<{
    /** The versions that count, the line that one of them has to reach, and what each person gets. */
    on: string[];
    threshold: string;
    amount: string;
    /**
     * What became of it. `tx` is absent when its answer got lost and the next run could no longer
     * tell which one it was.
     */
    decided?: { outcome: "Paid" | "Returned"; tx?: string };
  }>;
  /** Roles in `accounts`. */
  fund: string;
  people: string[];
  fallback_at: number;
  open_tx: string;
}

/**
 * Markets in another author's contracts (fixtures/third-party/stellar-hedge), which read GDP from
 * the feed.
 */
export interface HedgeRecord {
  guard: { id: string; wasm_sha256: string; deploy_tx: string };
  market: { id: string; wasm_sha256: string; deploy_tx: string };
  /** YES wins above it. 14 decimals, like the feed. */
  threshold: string;
  markets: Array<{
    /** Its number in their market contract. */
    id: number;
    /** The feed's name for the figure. */
    asset: string;
    resolves_from: number;
    add_asset_tx: string;
    create_tx: string;
    stakes: Array<{ role: string; side: "Yes" | "No"; amount: string; tx: string }>;
    resolve?: { status: string; price: string; tx: string };
    claims: Array<{ role: string; amount: string; tx: string }>;
  }>;
}

/**
 * The weather service's forecast of a day's high when its markets were opened. It is the line of
 * their question.
 */
export interface ForecastRecord {
  series: string;
  period: number;
  high: string;
  read_at: string;
}

export interface Contracts {
  oracle?: {
    id: string;
    deploy_tx: string;
    challenge_window: number;
    bond_amount: string;
    as_of_grace: number;
  };
  market?: { id: string; deploy_tx: string };
  /** One series of the oracle as a SEP-40 price feed. */
  feed?: { id: string; deploy_tx: string; series: string; first_period: number };
  swap?: { id: string; deploy_tx: string };
  cover?: { id: string; deploy_tx: string };
  aid?: { id: string; deploy_tx: string };
  /** Passes on what a run of `workflow` on GitHub, started by account `owner`, has read as well. */
  witness?: { id: string; deploy_tx: string; workflow: string; owner: string };
}

/** A run on GitHub that read figures of the oracle again, and showed the witness that it did. */
export interface ConfirmationRecord {
  repository: string;
  run: string;
  figures: number;
  at: string;
  tx: string;
}

export interface Deployment {
  /** `open`: an oracle whose attestors' keys are published, so that everybody can sign for it. */
  kind: "live" | "demo" | "rehearsal" | "open";
  network: string;
  network_passphrase: string;
  rpc_url: string;
  created_at: string;
  updated_at: string;
  key_source: "master-seed" | "files" | "published";
  accounts: Record<string, string>;
  attestors?: { threshold: number; public_keys_hex: string[] };
  native_sac?: string;
  wasm?: Record<string, { sha256: string; upload_tx: string }>;
  contracts?: Contracts;
  series?: Array<{ id: string; unit: string; scale: number; labels: string[]; tx?: string }>;
  vintages: VintageRecord[];
  skipped?: SkipRecord[];
  markets: MarketRecord[];
  notes?: NoteRecord[];
  swaps?: SwapRecord[];
  covers?: CoverRecord[];
  aids?: AidRecord[];
  hedge?: HedgeRecord;
  forecasts?: ForecastRecord[];
  confirmations?: ConfirmationRecord[];
  txs: TxRecord[];
  /** `pnpm demo`: one line per step of the SPEC §2 story. */
  demo_steps?: DemoStep[];
}

export interface DemoStep {
  step: string;
  what: string;
  outcome: string;
  tx?: string;
  explorer?: string;
}

/** How a market came out. */
export type Outcome = "YES" | "NO" | "VOID";

/** How a market settled, or nothing while it hasn't. */
export function settledOutcome(m: Pick<MarketRecord, "settle">): Outcome | undefined {
  if (!m.settle) return undefined;
  const { tag, values } = JSON.parse(m.settle.state) as {
    tag: string;
    values?: Array<{ tag: string }>;
  };
  const side = tag === "Resolved" ? values?.[0]?.tag : undefined;
  if (tag === "Open") return undefined;
  if (tag === "Void") return "VOID";
  if (side === "Yes") return "YES";
  if (side === "No") return "NO";
  throw new Error(`can't read the market state ${m.settle.state}`);
}

const NO_VERSION = ["Pending", "Unavailable", "NotAsked", "Failed"] as const;

/**
 * What the oracle told a market when it settled: a version, or why there was none. `Failed` stands
 * for an oracle that couldn't be asked by the market's deadline.
 */
export type SettledAnswer =
  { tag: "Ready"; value: string; label: string } | { tag: (typeof NO_VERSION)[number] };

export function settledAnswer(m: Pick<MarketRecord, "settle">): SettledAnswer | undefined {
  if (!m.settle) return undefined;
  const stored = JSON.parse(m.settle.answer) as {
    tag: string;
    values?: Array<{ tag: string; values?: string[] }>;
  };
  const { tag, values } = stored.tag === "Answered" ? stored.values![0]! : { tag: stored.tag };
  const why = NO_VERSION.find((x) => x === tag);
  if (why) return { tag: why };
  const [value, label] = values ?? [];
  if (tag !== "Ready" || value === undefined || label === undefined)
    throw new Error(`can't read the oracle's answer ${m.settle.answer}`);
  return { tag, value, label };
}

/** A policy as the files store it: `FirstPrint`, `Label(SECOND)`, `AsOf(1797800000)`. */
export function policyText(p: Policy): string {
  return p.tag === "FirstPrint" ? p.tag : `${p.tag}(${p.values[0]})`;
}

/** The policy behind such a text. */
export function parsePolicy(text: string): Policy {
  if (text === "FirstPrint") return { tag: "FirstPrint", values: undefined };
  const label = /^Label\((\w+)\)$/.exec(text)?.[1];
  if (label) return { tag: "Label", values: [label] };
  const at = /^AsOf\((\d+)\)$/.exec(text)?.[1];
  if (at) return { tag: "AsOf", values: [BigInt(at)] };
  throw new Error(`unknown policy ${text}`);
}
