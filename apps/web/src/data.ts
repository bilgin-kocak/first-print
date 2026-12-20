/**
 * Everything the page knows before it talks to a network: the committed BEA
 * fixtures and Commerce postings, and the deployment files that the scripts
 * write (`deployments/*.json`). Nothing here is typed in by hand.
 */
import { SERIES, formatQuarterPeriod } from "@first-print/core";
import beaIndex from "../../../fixtures/bea/index.json";
import postingsFile from "../../../fixtures/commerce/postings.json";

export interface Posting {
  tx_hash: string;
  ledger: number;
  posted_at: string;
  memo_hex: string;
  data_source: "horizon" | "history-archive";
}

export interface FixtureDoc {
  file: string;
  url: string;
  sha256: string;
  retrieved_at: string;
  extraction: {
    ok: boolean;
    label?: string;
    period?: number;
    value?: string;
    released_at?: string;
    bea_release?: string;
    title?: string;
    reason?: string;
  };
  posting?: { tx_hash: string; posted_at: string; ledger: number; memo_hex: string } | null;
  memo_match?: boolean;
}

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
  settle?: { state: string; answer: string; tx?: string };
  claims: Array<{ role: string; amount: string; tx: string }>;
}

export interface DemoStep {
  step: string;
  what: string;
  outcome: string;
  tx?: string;
  explorer?: string;
}

export interface Deployment {
  /** File name under deployments/, e.g. testnet-live.json. */
  file: string;
  kind: "live" | "demo" | "rehearsal";
  network: string;
  network_passphrase: string;
  rpc_url: string;
  created_at: string;
  updated_at: string;
  accounts: Record<string, string>;
  contracts?: {
    oracle?: { id: string; deploy_tx: string; challenge_window: number; bond_amount: string; as_of_grace: number };
    market?: { id: string; deploy_tx: string };
  };
  series?: Array<{ id: string; unit: string; scale: number; labels: string[]; tx?: string }>;
  vintages: VintageRecord[];
  markets: MarketRecord[];
  demo_steps?: DemoStep[];
}

export const FIXTURES: readonly FixtureDoc[] = (beaIndex as { entries: FixtureDoc[] }).entries;
export const POSTINGS: readonly Posting[] = (postingsFile as { postings: Posting[] }).postings;

/** Every deployment file in the repo at build time. A missing directory gives none. */
const deploymentModules = import.meta.glob<Omit<Deployment, "file">>("../../../deployments/*.json", {
  eager: true,
  import: "default",
});

export function loadDeployments(modules: Record<string, Omit<Deployment, "file">> = deploymentModules): Deployment[] {
  const order = { live: 0, demo: 1, rehearsal: 2 } as const;
  return Object.entries(modules)
    .map(([path, d]) => ({ ...d, file: path.split("/").pop() ?? path }))
    .filter((d) => d.contracts?.oracle)
    .sort((a, b) => order[a.kind] - order[b.kind] || a.file.localeCompare(b.file));
}

export const DEPLOYMENTS: readonly Deployment[] = loadDeployments();

export const GDP = SERIES.US_REAL_GDP_SAAR;

/** One label of one period: the release, its Commerce posting, and what the oracle recorded. */
export interface VersionRow {
  series: string;
  period: number;
  label: string;
  fixture?: FixtureDoc;
  /** Every record proposed for this label, oldest first (voided ones too). */
  records: VintageRecord[];
}

export function gdpPeriods(deployment?: Deployment): number[] {
  const periods = new Set<number>();
  for (const f of FIXTURES) {
    if (f.extraction.ok && f.extraction.period && f.extraction.label && (GDP.labels as readonly string[]).includes(f.extraction.label)) {
      periods.add(f.extraction.period);
    }
  }
  for (const v of deployment?.vintages ?? []) if (v.series === GDP.id) periods.add(v.period);
  return [...periods].sort((a, b) => b - a);
}

export function versionRows(period: number, deployment?: Deployment): VersionRow[] {
  return GDP.labels.map((label) => ({
    series: GDP.id,
    period,
    label,
    fixture: FIXTURES.find((f) => f.extraction.ok && f.extraction.period === period && f.extraction.label === label),
    records: (deployment?.vintages ?? []).filter((v) => v.series === GDP.id && v.period === period && v.label === label),
  }));
}

export function postingForMemo(memoHex: string): Posting | undefined {
  return POSTINGS.find((p) => p.memo_hex === memoHex.toLowerCase());
}

export function postingByTx(txHash: string): Posting | undefined {
  return POSTINGS.find((p) => p.tx_hash === txHash);
}

export function fixtureForMemo(memoHex: string): FixtureDoc | undefined {
  return FIXTURES.find((f) => f.sha256 === memoHex.toLowerCase());
}

export const periodName = (period: number) => formatQuarterPeriod(period);

export const LABEL_NAMES: Record<string, string> = {
  ADV: "Advance estimate",
  SECOND: "Second estimate",
  THIRD: "Third estimate",
};

/** "43" at scale 1 → "4.3". */
export function scaled(value: string | bigint, scale: number): string {
  const v = BigInt(value);
  if (scale === 0) return v.toString();
  const neg = v < 0n;
  const digits = (neg ? -v : v).toString().padStart(scale + 1, "0");
  return `${neg ? "-" : ""}${digits.slice(0, -scale)}.${digits.slice(-scale)}`;
}

export function xlm(stroops: string | bigint): string {
  const v = BigInt(stroops);
  const whole = v / 10_000_000n;
  const frac = v % 10_000_000n;
  return frac === 0n ? whole.toString() : `${whole}.${frac.toString().padStart(7, "0").replace(/0+$/, "")}`;
}
