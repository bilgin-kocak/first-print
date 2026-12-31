/** Everything the generated documents are made from, and the files that hold it. */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Deployment, ThirdPartySource } from "@first-print/chain";
import type { RevisionCase } from "../ampleforth";
import type { FeedHistory } from "../feed-history";
import type { IndexCorrection } from "../index-correction";
import type { Landfalls } from "../landfalls";
import type { LaborIndexEntry } from "../labor-fixtures";
import type {
  CancelledEstimate,
  JobsReport,
  KalshiTotals,
  MarketEvidence,
  PolymarketTotals,
} from "../market-evidence";
import type { ParisEvidence } from "../paris-evidence";
import type { ParisIndexEntry } from "../paris-fixtures";
import type { RevisedAnswers } from "../revised-answers";
import type { RevisionRules } from "../revision-rules";
import type { StellarAid } from "../stellar-aid";
import type { QuickBond, StormBond } from "../storm-bond";
import type { StormDocument } from "../storm-fixtures";
import type { StellarDemand } from "../stellar-demand";
import type { SwapIndices } from "../swap-indices";
import type { TreasuryRule } from "../treasury-rule";
import type { Season } from "../weather";
import type { WeatherEvidence } from "../weather-evidence";
import { DEMO_PATH, LIVE_PATH, OPEN_PATH, WEATHER_PATH } from "./format";

export interface FixtureEntry {
  file: string;
  url: string;
  sha256: string;
  expected: { label: string; period: number; value: string };
  extraction: {
    ok: boolean;
    label?: string;
    value?: string;
    released_at?: string;
    reason?: string;
  };
  prices: { ok: boolean; value?: string; reason?: string };
  posting: { tx_hash: string; posted_at: string; ledger: number; memo_hex: string } | null;
  memo_match: boolean | null;
  note?: string;
}

export interface TxCost {
  label: string;
  operation: string;
  hash: string;
  instructions: number;
  fee_charged_stroops: string;
}

/** A figure from a judgment, with the sentence it stands in and a link to that paragraph. */
export interface JudgmentFigure {
  value: string;
  citation: string;
  paragraph: number;
  url: string;
  quote: string;
}

export interface CourtCase {
  retrieved_at: string;
  judgments: Array<{ citation: string; court: string; date: string; url: string }>;
  figures: Record<
    "growth" | "growth_revised" | "target_argentina" | "target_courts" | "payment",
    JudgmentFigure
  >;
}

/**
 * What the agency that publishes an index tells people who tie a contract to it, in its own
 * sentences.
 */
export interface ContractGuide {
  retrieved_at: string;
  /** Why `pnpm fetch:evidence` doesn't refetch it. */
  read_with: string;
  publisher: string;
  title: string;
  source_url: string;
  last_modified: string;
  /** How much money follows the index, by the agency's estimate. */
  size: string;
  /** Its advice when the contract fixes a date. */
  as_of: string;
  /** Its advice when it doesn't. */
  version: string;
  why: string;
}

/**
 * US insurance for farmers against hurricanes. Its rule for storm data that changes later: a county
 * can still be added, and none is taken off the list.
 */
export interface FarmInsurance {
  retrieved_at: string;
  /** Why `pnpm fetch:evidence` doesn't refetch it. */
  read_with: string;
  publisher: string;
  program: string;
  rule: { source_url: string; sha256: string; title: string; quote: string };
  /** The rule at work: counties added half a year after a storm. */
  added: {
    source_url: string;
    title: string;
    date: string;
    storm: string;
    storm_year: number;
    quote: string;
    counties_as_printed: string[];
  };
  paid: { source_url: string; date: string; year: number; usd_millions: number; quote: string };
}

export interface Inputs {
  fixtures: FixtureEntry[];
  /** fixtures/labor/index.json: ALFRED vintages of PAYEMS, attested-only. */
  labor: LaborIndexEntry[];
  /** deployments/testnet.json, rewritten by every `pnpm demo`. */
  demo?: Deployment;
  /** deployments/testnet-live.json, written by `pnpm live bootstrap` and the watcher. */
  live?: Deployment;
  /**
   * deployments/testnet-weather.json: daily highs of New York, Houston and Paris on the live oracle,
   * and the bets on them.
   */
  days?: Deployment;
  /** deployments/testnet-open.json: an oracle whose attestors' keys are published. */
  open?: Deployment;
  /** ops/live/weather.json: the days that get markets. */
  season: Season;
  /**
   * fixtures/markets/gdp-q3-2026.json, written by `pnpm fetch:evidence` like the files below except
   * where it says otherwise.
   */
  markets: MarketEvidence;
  /** fixtures/markets/revised-answers.json */
  answers: RevisedAnswers;
  /** fixtures/markets/revision-rules.json */
  terms: RevisionRules;
  /** fixtures/markets/weather.json */
  weather: WeatherEvidence;
  /** fixtures/markets/paris.json */
  paris: ParisEvidence;
  /** fixtures/paris/index.json: two days in Paris with two official highs each. */
  parisNumbers: ParisIndexEntry[];
  /** The airport's reports of those days, by the names of their files. */
  parisReports: Record<string, string>;
  /** fixtures/markets/gdp-q3-2025.json */
  cancelled: CancelledEstimate;
  /** fixtures/markets/jobs-june-2025.json */
  jobs: JobsReport;
  /** fixtures/markets/kalshi-totals.json */
  totals: KalshiTotals;
  /** fixtures/markets/polymarket-totals.json */
  onChain: PolymarketTotals;
  /** fixtures/markets/stellar-demand.json */
  demand: StellarDemand;
  /** fixtures/rules/us-tips.json */
  treasury: TreasuryRule;
  /** fixtures/rules/inflation-swaps.json */
  indices: SwapIndices;
  /**
   * fixtures/rules/bls-price-adjustment.json, read in a web reader because bls.gov refuses scripts.
   */
  guide: ContractGuide;
  /** fixtures/feeds/chainlink-us-gdp.json */
  feed: FeedHistory;
  /** fixtures/feeds/ampleforth-bea-revision.json */
  revision: RevisionCase;
  /**
   * fixtures/third-party/stellar-hedge/source.json: whose contracts the demo settles on two
   * estimates.
   */
  hedge: ThirdPartySource;
  /** fixtures/cases/argentina-gdp-2013.json: figures quoted from two public judgments. */
  court: CourtCase;
  /** fixtures/storms/index.json: two hurricanes' pressure at landfall, each given twice. */
  storms: StormDocument[];
  /** fixtures/cases/landfalls.json: how often the center's two figures on a landfall differ. */
  landfalls: Landfalls;
  /** fixtures/cases/mexico-storm-bond-2015.json: a bond that waited for the final report. */
  bond: StormBond;
  /** fixtures/cases/jamaica-storm-bond-2025.json: a bond that paid before it was out. */
  quick: QuickBond;
  /** fixtures/rules/us-hurricane-insurance.json: insurance that later data can only add to. */
  farms: FarmInsurance;
  /** fixtures/cases/aid-on-stellar.json: aid that people already get on Stellar. */
  aid: StellarAid;
  /** fixtures/cases/us-cpi-error-2000.json: one corrected index, and two rules about it. */
  correction: IndexCorrection;
  /**
   * The source of the example contracts, compiled and tested by `pnpm test:rust`, and of the
   * script that asks the live witness.
   */
  examples: Record<"aid" | "ask" | "cover" | "swap", string>;
  /** docs/costs.json, written by `pnpm cost-report`. */
  costs?: { source: string; transactions: TxCost[] };
}

/**
 * Reads the committed files. Only the deployments and the cost report can be missing: scripts write
 * them.
 */
export function readInputs(root: string): Inputs {
  const text = (path: string) => readFileSync(join(root, path), "utf8");
  const read = <K extends keyof Inputs>(path: string) => JSON.parse(text(path)) as Inputs[K];
  const entries = <K extends keyof Inputs>(path: string) =>
    (JSON.parse(text(path)) as { entries: Inputs[K] }).entries;
  const written = <K extends "demo" | "live" | "days" | "open" | "costs">(path: string) =>
    existsSync(join(root, path)) ? read<K>(path) : undefined;
  const parisNumbers = entries<"parisNumbers">("fixtures/paris/index.json");
  const reports = parisNumbers.filter((e) => e.label === "REPORTS").map((e) => e.file);
  return {
    fixtures: entries<"fixtures">("fixtures/bea/index.json"),
    labor: entries<"labor">("fixtures/labor/index.json"),
    storms: entries<"storms">("fixtures/storms/index.json"),
    demo: written<"demo">(DEMO_PATH),
    live: written<"live">(LIVE_PATH),
    days: written<"days">(WEATHER_PATH),
    open: written<"open">(OPEN_PATH),
    markets: read<"markets">("fixtures/markets/gdp-q3-2026.json"),
    answers: read<"answers">("fixtures/markets/revised-answers.json"),
    terms: read<"terms">("fixtures/markets/revision-rules.json"),
    weather: read<"weather">("fixtures/markets/weather.json"),
    season: read<"season">("ops/live/weather.json"),
    paris: read<"paris">("fixtures/markets/paris.json"),
    parisNumbers,
    parisReports: Object.fromEntries(reports.map((f) => [f, text(`fixtures/paris/${f}`)])),
    cancelled: read<"cancelled">("fixtures/markets/gdp-q3-2025.json"),
    jobs: read<"jobs">("fixtures/markets/jobs-june-2025.json"),
    totals: read<"totals">("fixtures/markets/kalshi-totals.json"),
    onChain: read<"onChain">("fixtures/markets/polymarket-totals.json"),
    demand: read<"demand">("fixtures/markets/stellar-demand.json"),
    treasury: read<"treasury">("fixtures/rules/us-tips.json"),
    indices: read<"indices">("fixtures/rules/inflation-swaps.json"),
    guide: read<"guide">("fixtures/rules/bls-price-adjustment.json"),
    feed: read<"feed">("fixtures/feeds/chainlink-us-gdp.json"),
    revision: read<"revision">("fixtures/feeds/ampleforth-bea-revision.json"),
    hedge: read<"hedge">("fixtures/third-party/stellar-hedge/source.json"),
    court: read<"court">("fixtures/cases/argentina-gdp-2013.json"),
    landfalls: read<"landfalls">("fixtures/cases/landfalls.json"),
    bond: read<"bond">("fixtures/cases/mexico-storm-bond-2015.json"),
    quick: read<"quick">("fixtures/cases/jamaica-storm-bond-2025.json"),
    farms: read<"farms">("fixtures/rules/us-hurricane-insurance.json"),
    aid: read<"aid">("fixtures/cases/aid-on-stellar.json"),
    correction: read<"correction">("fixtures/cases/us-cpi-error-2000.json"),
    examples: {
      aid: text("examples/aid/src/lib.rs"),
      ask: text("examples/ask.mjs"),
      cover: text("examples/cover/src/lib.rs"),
      swap: text("examples/swap/src/lib.rs"),
    },
    costs: written<"costs">("docs/costs.json"),
  };
}
