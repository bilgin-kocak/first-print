/**
 * US Department of Commerce account on Stellar mainnet (read-only source of official release
 * hashes).
 */
export const COMMERCE_ACCOUNT = "GAZT5K7U6TA6EDYLRDULSTMXMLJQP3WN77MCC2Y6FZUTFWKSOYSXWTY2";

export const NETWORK_PASSPHRASES = {
  pubnet: "Public Global Stellar Network ; September 2015",
  testnet: "Test SDF Network ; September 2015",
  local: "Standalone Network ; February 2017",
} as const;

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
  pubnetAsset: (code: string, issuer: string) =>
    `https://stellar.expert/explorer/public/asset/${code}-${issuer}`,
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
    description:
      "US real GDP in Q3 2025, percent change at a seasonally adjusted annual rate (BEA)",
  },
  /** The same documents and labels as US_REAL_GDP_SAAR: one release states both figures. */
  US_PCE_PRICES_SAAR: {
    id: "US_PCE_PRICES_SAAR",
    name: "PCE prices",
    unit: "pct",
    scale: 1,
    labels: ["ADV", "SECOND", "THIRD"],
    maxTier: "GovAnchored",
    description:
      "US consumer prices (PCE price index), percent change at a seasonally adjusted annual rate (BEA)",
  },
  US_PAYEMS_CHG: {
    id: "US_PAYEMS_CHG",
    name: "Jobs added",
    unit: "thousands",
    scale: 0,
    labels: ["FIRST", "REV1", "REV2", "BENCH"],
    maxTier: "AttestedOnly",
    description:
      "US total nonfarm payroll change, thousands (BLS); attested-only, no government hash exists",
  },
  NHC_LANDFALL_MB: {
    id: "NHC_LANDFALL_MB",
    name: "Hurricane pressure",
    unit: "mb",
    scale: 0,
    labels: ["UPDATE", "REPORT"],
    maxTier: "AttestedOnly",
    description:
      "Central pressure of a hurricane at landfall, millibars (US National Hurricane Center); attested-only, no government hash exists",
  },
  NYC_HIGH_TEMP_F: {
    id: "NYC_HIGH_TEMP_F",
    name: "New York’s high",
    unit: "degF",
    scale: 0,
    labels: ["EVENING", "MORNING", "CORRECTED"],
    maxTier: "AttestedOnly",
    description:
      "Highest temperature of the day in Central Park, New York, °F (US National Weather Service); attested-only, no government hash exists",
  },
  HOU_HIGH_TEMP_F: {
    id: "HOU_HIGH_TEMP_F",
    name: "Houston’s high",
    unit: "degF",
    scale: 0,
    labels: ["EVENING", "MORNING", "CORRECTED"],
    maxTier: "AttestedOnly",
    description:
      "Highest temperature of the day at Hobby Airport, Houston, °F (US National Weather Service); attested-only, no government hash exists",
  },
  PAR_HIGH_TEMP_C: {
    id: "PAR_HIGH_TEMP_C",
    name: "Paris’s high",
    unit: "degC",
    scale: 1,
    labels: ["REPORTS", "RECORD"],
    maxTier: "AttestedOnly",
    description:
      "Highest temperature of the day at Charles de Gaulle airport, Paris, °C (Météo-France): in the airport’s half-hourly reports, then in the official climate record; attested-only, no government hash exists",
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
