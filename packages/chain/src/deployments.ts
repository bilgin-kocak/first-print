/**
 * deployments/*.json: the only place contract ids and transaction hashes are
 * written (SPEC §7: README tables are generated from these files). Every
 * value comes from a submitted transaction; nothing is typed in by hand.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { TxRecord } from "./tx";

export interface VintageRecord {
  series: string;
  period: number;
  label: string;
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
  /** `tx` is absent when the network had forgotten the transaction before a run of ours looked: anyone may settle a market. */
  settle?: { state: string; answer: string; tx?: string };
  /** `tx` is absent when its answer got lost and the network had forgotten it by the next try. */
  claims: Array<{ role: string; amount: string; tx?: string }>;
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
  pay?: { answer: { label: string; value: string }; coupon_bps: number; amount: string; tx: string };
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

/** Markets in another author's contracts (fixtures/third-party/stellar-hedge), which read GDP from the feed. */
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

export interface Deployment {
  kind: "live" | "demo" | "rehearsal";
  network: string;
  network_passphrase: string;
  rpc_url: string;
  created_at: string;
  updated_at: string;
  key_source: "master-seed" | "files";
  accounts: Record<string, string>;
  attestors?: { threshold: number; public_keys_hex: string[] };
  native_sac?: string;
  wasm?: Record<string, { sha256: string; upload_tx: string }>;
  contracts?: {
    oracle?: { id: string; deploy_tx: string; challenge_window: number; bond_amount: string; as_of_grace: number };
    market?: { id: string; deploy_tx: string };
    /** One series of the oracle as a SEP-40 price feed. */
    feed?: { id: string; deploy_tx: string; series: string; first_period: number };
    swap?: { id: string; deploy_tx: string };
  };
  series?: Array<{ id: string; unit: string; scale: number; labels: string[]; tx?: string }>;
  vintages: VintageRecord[];
  markets: MarketRecord[];
  notes?: NoteRecord[];
  swaps?: SwapRecord[];
  hedge?: HedgeRecord;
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

export class DeploymentFile {
  private constructor(
    readonly path: string,
    readonly data: Deployment,
  ) {}

  static exists(path: string): boolean {
    return existsSync(path);
  }

  static load(path: string): DeploymentFile {
    return new DeploymentFile(path, JSON.parse(readFileSync(path, "utf8")) as Deployment);
  }

  static create(path: string, init: Omit<Deployment, "created_at" | "updated_at" | "vintages" | "markets" | "txs">): DeploymentFile {
    const now = new Date().toISOString();
    const f = new DeploymentFile(path, { ...init, created_at: now, updated_at: now, vintages: [], markets: [], txs: [] });
    f.save();
    return f;
  }

  /** Appends a transaction to the log and saves at once, so a later failure loses nothing. */
  record(tx: TxRecord): TxRecord {
    this.data.txs.push(tx);
    this.save();
    return tx;
  }

  save(): void {
    this.data.updated_at = new Date().toISOString();
    mkdirSync(dirname(this.path), { recursive: true });
    writeFileSync(this.path, JSON.stringify(this.data, null, 2) + "\n");
  }

  require<K extends keyof Deployment>(key: K): NonNullable<Deployment[K]> {
    const v = this.data[key];
    if (v === undefined || v === null) throw new Error(`${this.path} has no ${String(key)} yet`);
    return v as NonNullable<Deployment[K]>;
  }
}
