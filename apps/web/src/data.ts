/**
 * Everything the page knows before it talks to a network: the committed BEA
 * fixtures and Commerce postings, and the deployment files that the scripts
 * write (`deployments/*.json`). Nothing here is typed in by hand.
 */
import type { Contracts, Deployment as DeploymentFile, HedgeRecord, MarketRecord, NoteRecord, SwapRecord, VintageRecord } from "@first-print/chain/records";
import type { TxRecord } from "@first-print/chain/tx";
import { SERIES, formatPeriod, formatQuarterPeriod, scaled, xlm as plainXlm } from "@first-print/core";
import beaIndex from "../../../fixtures/bea/index.json";
import postingsFile from "../../../fixtures/commerce/postings.json";
import laborIndex from "../../../fixtures/labor/index.json";
import revised from "../../../fixtures/markets/revised-answers.json";
import stormIndex from "../../../fixtures/storms/index.json";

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
  /** What BEA's server said about the file when it was downloaded. */
  http?: { last_modified: string | null };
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
  /** The PCE price index from the same document. */
  prices?: { ok: boolean; value?: string; reason?: string };
  posting?: { tx_hash: string; posted_at: string; ledger: number; memo_hex: string } | null;
  memo_match?: boolean;
}

/** One ALFRED vintage of PAYEMS (fixtures/labor/index.json). Attested-only: no government hash exists. */
interface LaborDoc {
  file: string;
  url: string;
  sha256: string;
  retrieved_at: string;
  series: string;
  period: number;
  label: string;
  vintage: string;
  bls_release: string;
  released_at: string;
  extraction: { ok: boolean; value?: string; level?: string; previous?: string; reason?: string };
}

/** A deployment file as the scripts write it, of which `loadDeployments` keeps those with an oracle. */
export interface Deployment extends Omit<DeploymentFile, "contracts" | "key_source" | "txs"> {
  /** File name under deployments/, e.g. testnet-live.json. */
  file: string;
  contracts: Contracts & Required<Pick<Contracts, "oracle">>;
  /** Everything the run submitted. `refused` says why the contract refused a call that was sent to be refused. */
  txs?: TxRecord[];
}
export type { HedgeRecord, MarketRecord, NoteRecord, SwapRecord, VintageRecord };
export { scaled };

export const FIXTURES: readonly FixtureDoc[] = (beaIndex as { entries: FixtureDoc[] }).entries;
export const POSTINGS: readonly Posting[] = (postingsFile as { postings: Posting[] }).postings;
/** The day of Commerce's first posting. A release from before it has no hash, and never will. */
export const FIRST_POSTING = POSTINGS.map((p) => p.posted_at.slice(0, 10)).sort()[0]!;
export const LABOR: readonly LaborDoc[] = (laborIndex as { entries: LaborDoc[] }).entries;
/** The hurricane center's documents. */
export const STORM_DOCS = stormIndex.entries;

/** Every deployment file in the repo at build time. A missing directory gives none. */
const deploymentModules = import.meta.glob<DeploymentFile>("../../../deployments/*.json", {
  eager: true,
  import: "default",
});

export function loadDeployments(modules: Record<string, DeploymentFile> = deploymentModules): Deployment[] {
  const order = { live: 0, demo: 1, rehearsal: 2 } as const;
  return Object.entries(modules)
    .flatMap(([path, d]) =>
      d.contracts?.oracle ? [{ ...d, contracts: { ...d.contracts, oracle: d.contracts.oracle }, file: path.split("/").pop() ?? path }] : [],
    )
    .sort((a, b) => order[a.kind] - order[b.kind] || a.file.localeCompare(b.file));
}

export const DEPLOYMENTS: readonly Deployment[] = loadDeployments();

export const GDP = SERIES.US_REAL_GDP_SAAR;
/** Q3 2025, whose advance estimate BEA cancelled, on the series the demo registers for it. */
export const GDP_2025Q3 = SERIES.US_GDP_2025Q3;
/** Consumer prices, from the same documents as GDP. */
export const PRICES = SERIES.US_PCE_PRICES_SAAR;
export const PAYEMS = SERIES.US_PAYEMS_CHG;
export const STORMS = SERIES.NHC_LANDFALL_MB;
/** The one payroll month in the fixtures: June 2025. */
export const PAYEMS_PERIOD = 202506;

/** BEA's document for one estimate of one quarter, when it could be read. */
export function release(period: number, label: string): FixtureDoc | undefined {
  return FIXTURES.find((f) => f.extraction.ok && f.extraction.period === period && f.extraction.label === label);
}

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

/**
 * What BEA had published for one estimate, by the St. Louis Fed's archive. It can be out days before Commerce posts
 * the hash of its document. Nothing settles on it.
 */
export function published(period: number, label: string): { on: string; figure: string } | undefined {
  const report = revised.growth.reports.find((r) => r.period === `${Math.floor(period / 10)}-Q${period % 10}`);
  // Without an official first figure, the ones that followed can't be counted as second and third.
  if (!report?.paid.official) return undefined;
  const later = report.later.map(([on, figure]) => ({ on: on!, figure: figure! }));
  return [report.paid, ...later][(GDP.labels as readonly string[]).indexOf(label)];
}

export function versionRows(period: number, deployment?: Deployment): VersionRow[] {
  return GDP.labels.map((label) => ({
    series: GDP.id,
    period,
    label,
    fixture: release(period, label),
    records: (deployment?.vintages ?? []).filter((v) => v.series === GDP.id && v.period === period && v.label === label),
  }));
}

/** One payroll label: its ALFRED vintage and what the oracle recorded. */
export interface PayrollRow {
  label: string;
  doc?: LaborDoc;
  records: VintageRecord[];
}

export function payrollRows(deployment?: Deployment, period = PAYEMS_PERIOD): PayrollRow[] {
  return PAYEMS.labels.map((label) => ({
    label,
    doc: LABOR.find((d) => d.extraction.ok && d.period === period && d.label === label),
    records: (deployment?.vintages ?? []).filter((v) => v.series === PAYEMS.id && v.period === period && v.label === label),
  }));
}

/** "202506" → "June 2025". */
export function monthName(period: number): string {
  const d = new Date(Date.UTC(Math.floor(period / 100), (period % 100) - 1, 1));
  return d.toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
}

/** The storm that a period of STORMS stands for: 2015220 → { name: "Patricia", year: 2015 }. */
export function stormOf(period: number): { name: string; year: number } {
  const printed = STORM_DOCS.find((d) => d.period === period)?.name;
  const name = printed ? printed[0] + printed.slice(1).toLowerCase() : formatPeriod(period);
  return { name, year: Math.floor(period / 1000) };
}

/** A payroll change in thousands: "147" → "+147K", "-13" → "−13K". */
export function jobs(value: string | bigint): string {
  const v = BigInt(value);
  return v > 0n ? `+${v}K` : v < 0n ? `−${-v}K` : "0K";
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
  INITIAL: "Initial estimate",
  UPDATED: "Updated estimate",
  FIRST: "First print",
  REV1: "First revision",
  REV2: "Second revision",
  BENCH: "Benchmark revision",
  UPDATE: "Landfall bulletin",
  REPORT: "Final report",
};

/** An amount in XLM with thousands separators: "1,000" or "44.5". */
export function xlm(stroops: string | bigint): string {
  return plainXlm(stroops).replace(/^-?\d+/, (whole) => BigInt(whole).toLocaleString("en-US"));
}
