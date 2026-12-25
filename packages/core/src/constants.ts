/** US Department of Commerce account on Stellar mainnet (read-only source of official release hashes). */
export const COMMERCE_ACCOUNT = "GAZT5K7U6TA6EDYLRDULSTMXMLJQP3WN77MCC2Y6FZUTFWKSOYSXWTY2";

export const NETWORK_PASSPHRASES = {
  pubnet: "Public Global Stellar Network ; September 2015",
  testnet: "Test SDF Network ; September 2015",
  local: "Standalone Network ; February 2017",
} as const;

export type NetworkName = keyof typeof NETWORK_PASSPHRASES;

export const DEFAULT_HORIZON = {
  pubnet: "https://horizon.stellar.org",
  testnet: "https://horizon-testnet.stellar.org",
  local: "http://localhost:8000",
} as const;

export const DEFAULT_RPC = {
  testnet: "https://soroban-testnet.stellar.org",
  local: "http://localhost:8000/rpc",
} as const;

export const EXPLORER = {
  pubnetTx: (hash: string) => `https://stellar.expert/explorer/public/tx/${hash}`,
  pubnetAccount: (id: string) => `https://stellar.expert/explorer/public/account/${id}`,
  pubnetAsset: (code: string, issuer: string) => `https://stellar.expert/explorer/public/asset/${code}-${issuer}`,
  testnetTx: (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`,
  testnetContract: (id: string) => `https://stellar.expert/explorer/testnet/contract/${id}`,
} as const;

export type Tier = "GovAnchored" | "AttestedOnly";

export interface SeriesDefinition {
  id: string;
  /** What people call the figure. */
  name: string;
  unit: string;
  scale: number;
  labels: readonly string[];
  /** Highest trust tier this series can ever carry. */
  maxTier: Tier;
  description: string;
}

export const SERIES = {
  US_REAL_GDP_SAAR: {
    id: "US_REAL_GDP_SAAR",
    name: "GDP growth",
    unit: "pct",
    scale: 1,
    labels: ["ADV", "SECOND", "THIRD"],
    maxTier: "GovAnchored",
    description: "US real GDP, percent change at a seasonally adjusted annual rate (BEA)",
  },
  /**
   * Q3 2025 under the names BEA gave it after the government shutdown: the
   * advance estimate was cancelled, and one "initial" and one "updated"
   * estimate came out instead. A series can't get new labels, so `pnpm demo`,
   * which replays that quarter, registers a series of its own for it.
   */
  US_GDP_2025Q3: {
    id: "US_GDP_2025Q3",
    name: "GDP growth",
    unit: "pct",
    scale: 1,
    labels: ["ADV", "INITIAL", "UPDATED"],
    maxTier: "GovAnchored",
    description: "US real GDP in Q3 2025, percent change at a seasonally adjusted annual rate (BEA)",
  },
  /** The same documents and labels as US_REAL_GDP_SAAR: one release states both figures. */
  US_PCE_PRICES_SAAR: {
    id: "US_PCE_PRICES_SAAR",
    name: "PCE prices",
    unit: "pct",
    scale: 1,
    labels: ["ADV", "SECOND", "THIRD"],
    maxTier: "GovAnchored",
    description: "US consumer prices (PCE price index), percent change at a seasonally adjusted annual rate (BEA)",
  },
  US_PAYEMS_CHG: {
    id: "US_PAYEMS_CHG",
    name: "Jobs added",
    unit: "thousands",
    scale: 0,
    labels: ["FIRST", "REV1", "REV2", "BENCH"],
    maxTier: "AttestedOnly",
    description: "US total nonfarm payroll change, thousands (BLS); attested-only, no government hash exists",
  },
  NHC_LANDFALL_MB: {
    id: "NHC_LANDFALL_MB",
    name: "Hurricane pressure",
    unit: "mb",
    scale: 0,
    labels: ["UPDATE", "REPORT"],
    maxTier: "AttestedOnly",
    description: "Central pressure of a hurricane at landfall, millibars (US National Hurricane Center); attested-only, no government hash exists",
  },
} as const satisfies Record<string, SeriesDefinition>;

/** The series that takes a BEA estimate with this label. */
export const gdpSeries = (label: string) =>
  label === "INITIAL" || label === "UPDATED" ? SERIES.US_GDP_2025Q3.id : SERIES.US_REAL_GDP_SAAR.id;

/** BEA title word ("(Second Estimate)") to oracle label. */
export const BEA_TITLE_LABELS: Readonly<Record<string, string>> = {
  Advance: "ADV",
  Second: "SECOND",
  Third: "THIRD",
  Initial: "INITIAL",
  Updated: "UPDATED",
};

/** Extractor identifiers. The sha256 of one is the `extractor` field of a signed claim. */
export const BEA_GDP_EXTRACTOR_ID = "bea-gdp-headline/1";
/** The PCE price index from the same document. */
export const BEA_PCE_EXTRACTOR_ID = "bea-pce-prices/1";
/** The same rules applied to BEA's web page for the release. */
export const BEA_GDP_HTML_EXTRACTOR_ID = "bea-gdp-headline-html/1";
export const BEA_PCE_HTML_EXTRACTOR_ID = "bea-pce-prices-html/1";

/** Quarterly periods are encoded as YYYYQ (Q3 2026 = 20263). */
export function quarterPeriod(year: number, quarter: number): number {
  if (!Number.isInteger(year) || year < 1900 || year > 9999) throw new Error(`bad year ${year}`);
  if (!Number.isInteger(quarter) || quarter < 1 || quarter > 4) throw new Error(`bad quarter ${quarter}`);
  return year * 10 + quarter;
}

/** The quarter (YYYYQ) or month (YYYYMM) after this one. Storms are numbered, so none comes after another. */
export function nextPeriod(period: number): number | undefined {
  if (period > 999_999) return undefined;
  const [unit, last] = period < 100_000 ? [10, 4] : [100, 12];
  return period % unit < last ? period + 1 : (Math.floor(period / unit) + 1) * unit + 1;
}

/** The ocean basins in the National Hurricane Center's storm numbers: Atlantic, eastern and central Pacific. */
const BASINS = ["AL", "EP", "CP"];

/** Storms are encoded as YYYYBNN, with B for the basin and NN for the storm's number that year (EP202015 = 2015220). */
export function stormPeriod(storm: string): number {
  const m = /^([A-Z]{2})(\d{2})(\d{4})$/.exec(storm);
  const basin = m ? BASINS.indexOf(m[1]!) + 1 : 0;
  if (!m || basin === 0 || m[2] === "00") throw new Error(`bad storm number ${storm}`);
  return Number(m[3]) * 1000 + basin * 100 + Number(m[2]);
}

export function formatQuarterPeriod(period: number): string {
  return `Q${period % 10} ${Math.floor(period / 10)}`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** A period of any encoding: YYYYQ (five digits) → "Q3 2026", YYYYMM (six) → "Jun 2025", YYYYBNN (seven) → "EP202015". */
export function formatPeriod(period: number): string {
  if (period >= 1_000_000 && period <= 9_999_999) {
    const basin = BASINS[(Math.floor(period / 100) % 10) - 1];
    const number = period % 100;
    if (!basin || number === 0) throw new Error(`bad storm period ${period}`);
    return `${basin}${String(number).padStart(2, "0")}${Math.floor(period / 1000)}`;
  }
  if (period >= 100_000 && period <= 999_999) {
    const month = MONTHS[(period % 100) - 1];
    if (!month) throw new Error(`bad monthly period ${period}`);
    return `${month} ${Math.floor(period / 100)}`;
  }
  if (period >= 10_000 && period <= 99_999 && period % 10 >= 1 && period % 10 <= 4) return formatQuarterPeriod(period);
  throw new Error(`bad period ${period}`);
}

/** Stroops as XLM (1 XLM = 10^7 stroops), without trailing zeros: 1200000000 → "120", 13239 → "0.0013239". */
export function xlm(stroops: string | bigint): string {
  const v = BigInt(stroops);
  const whole = v / 10_000_000n;
  const frac = (v % 10_000_000n).toString().padStart(7, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : whole.toString();
}
