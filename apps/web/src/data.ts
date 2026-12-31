/**
 * Everything the page knows before it talks to a network: the committed BEA
 * fixtures and Commerce postings, and the deployment files that the scripts
 * write (`deployments/*.json`). Nothing here is typed in by hand.
 */
import type {
  Contracts,
  Deployment as DeploymentFile,
  HedgeRecord,
  MarketRecord,
  NoteRecord,
  SwapRecord,
  VintageRecord,
} from "@first-print/chain/records";
import type { TxRecord } from "@first-print/chain/tx";
import { SERIES, formatPeriod } from "@first-print/core";
import beaIndex from "../../../fixtures/bea/index.json";
import postingsFile from "../../../fixtures/commerce/postings.json";
import laborIndex from "../../../fixtures/labor/index.json";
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

/**
 * One ALFRED vintage of PAYEMS (fixtures/labor/index.json). Attested-only: no government hash
 * exists.
 */
export interface LaborDoc {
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

/**
 * A deployment file as the scripts write it, of which `loadDeployments` keeps those with an oracle.
 */
export interface Deployment extends Omit<
  DeploymentFile,
  "contracts" | "key_source" | "kind" | "txs"
> {
  /** File name under deployments/, e.g. testnet-live.json. */
  file: string;
  kind: Exclude<DeploymentFile["kind"], "open">;
  contracts: Contracts & Required<Pick<Contracts, "oracle">>;
  /**
   * Everything the run submitted. `refused` says why the contract refused a call that was sent to
   * be refused.
   */
  txs?: TxRecord[];
}
export type { HedgeRecord, MarketRecord, NoteRecord, SwapRecord, VintageRecord };

export const FIXTURES: readonly FixtureDoc[] = (beaIndex as { entries: FixtureDoc[] }).entries;
export const POSTINGS: readonly Posting[] = (postingsFile as { postings: Posting[] }).postings;
/** The day of Commerce's first posting. A release from before it has no hash, and never will. */
export const FIRST_POSTING = POSTINGS.map((p) => p.posted_at.slice(0, 10)).sort()[0]!;
export const LABOR: readonly LaborDoc[] = (laborIndex as { entries: LaborDoc[] }).entries;
/** The hurricane center's documents. */
export const STORM_DOCS = stormIndex.entries;
export type StormDoc = (typeof STORM_DOCS)[number];
/** When a figure first came out. A report can be updated later, and then its cover has both days. */
export const firstOut = (doc: StormDoc): string => doc.first_dated ?? doc.released_at;

/** Every deployment file in the repo at build time. A missing directory gives none. */
const deploymentModules = import.meta.glob<DeploymentFile>("../../../deployments/*.json", {
  eager: true,
  import: "default",
});

/** The daily weather markets run on the live contracts, and only their records are apart. */
const WEATHER_FILE = "testnet-weather.json";

/** The deployment files with an oracle, the live one first and with the weather's records in it. */
export function loadDeployments(
  modules: Record<string, DeploymentFile> = deploymentModules,
): Deployment[] {
  const order = { live: 0, demo: 1, rehearsal: 2 } as const;
  const all = Object.entries(modules).flatMap(([path, d]) =>
    // Anybody can sign what is on an open one, so none of its figures belong in the lists.
    d.contracts?.oracle && d.kind !== "open"
      ? [
          {
            ...d,
            kind: d.kind,
            contracts: { ...d.contracts, oracle: d.contracts.oracle },
            file: path.split("/").pop() ?? path,
          },
        ]
      : [],
  );
  const weather = all.find((d) => d.file === WEATHER_FILE);
  return all
    .filter((d) => d !== weather)
    .map((d) =>
      weather && weather.contracts.oracle.id === d.contracts.oracle.id
        ? {
            ...d,
            vintages: [...d.vintages, ...weather.vintages],
            markets: [...d.markets, ...weather.markets],
            forecasts: weather.forecasts,
            txs: [...(d.txs ?? []), ...(weather.txs ?? [])],
          }
        : d,
    )
    .sort((a, b) => order[a.kind] - order[b.kind] || a.file.localeCompare(b.file));
}

export const DEPLOYMENTS: readonly Deployment[] = loadDeployments();

/** The oracle whose keys are published, for the visitors who rob a contract with them. */
export interface OpenOracle {
  oracle: string;
  /** The contract that passes on this oracle's answers only with GitHub's signature. */
  witness: string;
  /** How many of its keys have to sign. */
  threshold: number;
  /** An aid contract that nobody but its robbers uses. Its code is that of the live one. */
  aid: string;
  /** The hash of the witness's code. */
  witnessCode?: string;
}

export function openOracle(modules = deploymentModules): OpenOracle | undefined {
  const open = Object.values(modules).find((d) => d.kind === "open");
  const { contracts, attestors, wasm } = open ?? {};
  if (!contracts?.oracle || !contracts.witness || !contracts.aid || !attestors) return undefined;
  return {
    oracle: contracts.oracle.id,
    witness: contracts.witness.id,
    threshold: attestors.threshold,
    aid: contracts.aid.id,
    witnessCode: wasm?.witness?.sha256,
  };
}

export const GDP = SERIES.US_REAL_GDP_SAAR;
/** Q3 2025, whose advance estimate BEA cancelled, on the series the demo registers for it. */
export const GDP_2025Q3 = SERIES.US_GDP_2025Q3;
/** Consumer prices, from the same documents as GDP. */
export const PRICES = SERIES.US_PCE_PRICES_SAAR;
export const PAYEMS = SERIES.US_PAYEMS_CHG;
export const STORMS = SERIES.NHC_LANDFALL_MB;
export const HOUSTON = SERIES.HOU_HIGH_TEMP_F;
export const NEW_YORK = SERIES.NYC_HIGH_TEMP_F;
export const PARIS = SERIES.PAR_HIGH_TEMP_C;
/** The one payroll month in the fixtures: June 2025. */
export const PAYEMS_PERIOD = 202506;

/** BEA's document for one estimate of one quarter, when it could be read. */
export function release(period: number, label: string): FixtureDoc | undefined {
  return FIXTURES.find(
    (f) => f.extraction.ok && f.extraction.period === period && f.extraction.label === label,
  );
}

/** Hurricane Patricia, by its number in the series: the storm that Mexico's bond paid for. */
export const PATRICIA = 2015220;

/** The document for one version of one storm's figure. */
export const stormDoc = (period: number, label: string) =>
  STORM_DOCS.find((d) => d.period === period && d.label === label);

/** The storm that a period of STORMS stands for: 2015220 → { name: "Patricia", year: 2015 }. */
export function stormOf(period: number): { name: string; year: number } {
  const printed = STORM_DOCS.find((d) => d.period === period)?.name;
  const name = printed ? printed[0] + printed.slice(1).toLowerCase() : formatPeriod(period);
  return { name, year: Math.floor(period / 1000) };
}

export function postingByTx(txHash: string): Posting | undefined {
  return POSTINGS.find((p) => p.tx_hash === txHash);
}

export function fixtureForMemo(memoHex: string): FixtureDoc | undefined {
  return FIXTURES.find((f) => f.sha256 === memoHex.toLowerCase());
}
