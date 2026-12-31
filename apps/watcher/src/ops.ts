/**
 * Operations shared by `pnpm live` and `pnpm demo`: propose a document's
 * figures through the full pipeline and write down what the oracle then holds.
 */
import { basename } from "node:path";
import {
  EXPLORER,
  SERIES,
  blsReleaseTime,
  checkPayemsLabel,
  extractPayemsChange,
  scaled,
  sha256Hex,
  utf8,
  type OfficialPosting,
} from "@first-print/core";
import { extractLandfall, type GdpExtraction, type ReleaseFigure } from "@first-print/core/extract";
import {
  eventTx,
  isVersion,
  oracleClient,
  versionName,
  type DeploymentFile,
  type Keys,
  type Net,
  type TxRecord,
  type VintageRecord,
} from "@first-print/chain";
import { type AttestedFigure, attestedOnlyVintage, gdpVintage } from "./attest";
import type { DownloadedPdf } from "./bea";
import { paths, readJson, repoRoot, type BeaIndexFile } from "./fixtures";
import { parisFigure, type ParisDocument } from "./paris";
import { RefusedError, prepareGdp } from "./pipeline";
import { proposeVintage, type ProposeOutcome } from "./propose";
import type { WeatherReport } from "./weather";

export interface OpsContext {
  file: DeploymentFile;
  net: Net;
  keys: Keys;
  /** mainnet Horizon, for re-checking Commerce postings */
  horizon: string;
  root?: string;
  log: (msg: string) => void;
}

export const txLine = (r: TxRecord) => `${r.hash}${r.explorer ? ` ${r.explorer}` : ""}`;
export const showJson = (v: unknown, indent?: number) =>
  JSON.stringify(v, (_k, x: unknown) => (typeof x === "bigint" ? x.toString() : x), indent);

const sourceUrlFor = (root: string, docSha256: string) =>
  readJson<BeaIndexFile>(paths(root).beaIndex).entries.find((e) => e.sha256 === docSha256)?.url;

/**
 * Writes a version that the oracle holds into the deployment file, once. A
 * proposal can go through although its answer gets lost. The oracle then has a
 * version that the file lacks, and its event gives the transaction.
 */
async function recordVintage(
  ctx: OpsContext,
  oracleId: string,
  outcome: ProposeOutcome,
  v: Omit<VintageRecord, "attempt" | "propose_tx">,
): Promise<void> {
  const { file, net, log } = ctx;
  const { series, period, label, ...rest } = v;
  const { attempt } = outcome;
  let tx: TxRecord | undefined;
  if (outcome.status === "proposed") tx = outcome.record;
  else {
    if (file.data.vintages.some((x) => isVersion(v)(x) && x.attempt === attempt)) return;
    tx = await eventTx(
      net,
      oracleId,
      oracleClient(net, oracleId).proposedEventFilter({ series, period, label }),
      `propose ${versionName(v)}`,
    );
    if (!tx)
      throw new Error(
        `${versionName(v)} is on the oracle, but not in ${file.path}, and the network has forgotten its transaction`,
      );
    log(`${versionName(v)}: ${file.path} lacked it; found ${txLine(tx)}`);
  }
  file.data.vintages.push({ series, period, label, attempt, ...rest, propose_tx: tx.hash });
  file.record(tx);
}

/**
 * Hash → posting, read again from mainnet → extraction → attest → propose, then record it. One
 * figure per call: growth unless told otherwise.
 */
export async function proposeDocument(
  ctx: OpsContext,
  pdf: Uint8Array,
  opts: { name: string; sourceUrl?: string; postings?: OfficialPosting[]; figure?: ReleaseFigure },
): Promise<{
  outcome: ProposeOutcome;
  extraction: GdpExtraction;
  docSha256: string;
  posting: OfficialPosting;
}> {
  const { file, net, keys, log } = ctx;
  const root = ctx.root ?? repoRoot();
  const oracleId = file.require("contracts").oracle?.id;
  if (!oracleId) throw new Error("deploy first");
  const prep = await prepareGdp(pdf, {
    horizon: ctx.horizon,
    root,
    postings: opts.postings,
    figure: opts.figure,
  });
  const ex = prep.extraction;
  log(
    `${opts.name}: ${ex.series} ${ex.label} ${ex.period} = ${ex.valueText}% (${ex.title}); posting ${EXPLORER.pubnetTx(prep.posting.tx_hash)}`,
  );
  const v = gdpVintage(ex, prep.docSha256, prep.posting);
  const outcome = await proposeVintage({
    net,
    oracleId,
    submitter: keys.keypair("admin"),
    attestorSeeds: keys.attestorSeeds(),
    series: ex.series,
    period: ex.period,
    vintage: v,
    log,
  });
  await recordVintage(ctx, oracleId, outcome, {
    series: ex.series,
    period: ex.period,
    label: v.label,
    value: v.value.toString(),
    released_at: Number(v.releasedAt),
    doc_sha256: prep.docSha256,
    tier: "GovAnchored",
    commerce_tx: prep.posting.tx_hash,
    source_url: opts.sourceUrl ?? sourceUrlFor(root, prep.docSha256),
  });
  if (outcome.status === "proposed" && outcome.record.explorer)
    log(`explorer: ${outcome.record.explorer}`);
  return { outcome, extraction: ex, docSha256: prep.docSha256, posting: prep.posting };
}

/**
 * Every figure in a GDP release that the oracle has a series for. Growth goes
 * first, because the markets wait for it: whatever is wrong with the PCE price
 * index must not hold that up. Safe to repeat until both are in.
 */
export async function proposeRelease(
  ctx: OpsContext,
  posting: OfficialPosting,
  pdf: DownloadedPdf,
): Promise<void> {
  const doc = {
    name: basename(new URL(pdf.url).pathname),
    sourceUrl: pdf.url,
    postings: [posting],
  };
  await proposeDocument(ctx, pdf.bytes, doc);
  if (!ctx.file.data.series?.some((s) => s.id === SERIES.US_PCE_PRICES_SAAR.id)) return;
  await proposeDocument(ctx, pdf.bytes, { ...doc, figure: "prices" }).catch((e: Error) => {
    throw new Error(`growth is recorded, PCE prices aren't: ${e.message}`, { cause: e });
  });
}

/** Attests a figure that no government hash backs, proposes it and records it. */
async function proposeAttestedOnly(
  ctx: OpsContext,
  figure: AttestedFigure,
  sourceUrl: string,
): Promise<ProposeOutcome> {
  const { file, net, keys, log } = ctx;
  const oracleId = file.require("contracts").oracle?.id;
  if (!oracleId) throw new Error("deploy first");
  const { series, period, label } = figure;
  const outcome = await proposeVintage({
    net,
    oracleId,
    submitter: keys.keypair("admin"),
    attestorSeeds: keys.attestorSeeds(),
    series,
    period,
    vintage: attestedOnlyVintage(figure),
    log,
  });
  await recordVintage(ctx, oracleId, outcome, {
    series,
    period,
    label,
    value: figure.value.toString(),
    released_at: figure.releasedAt,
    doc_sha256: figure.docSha256,
    tier: "AttestedOnly",
    source_url: sourceUrl,
  });
  return outcome;
}

/**
 * The payroll change of one month from one ALFRED vintage, for US_PAYEMS_CHG.
 * Refuses (throws) if the CSV doesn't extract, isn't of the release's own day,
 * or the label doesn't fit it.
 */
export async function proposePayems(
  ctx: OpsContext,
  doc: { label: string; period: number; csv: string; releasedAt: number; sourceUrl: string },
): Promise<{ outcome: ProposeOutcome; value: bigint; docSha256: string }> {
  const ex = extractPayemsChange(doc.csv, doc.period);
  if (!ex.ok) throw new RefusedError(`${doc.sourceUrl}: ${ex.reason}`);
  if (blsReleaseTime(ex.vintage) !== doc.releasedAt)
    throw new RefusedError(
      `${doc.sourceUrl}: it is of ${ex.vintage}, another day than the release`,
    );
  const misfit = checkPayemsLabel(doc.label, ex.monthsAfter);
  if (misfit) throw new RefusedError(`${doc.sourceUrl}: ${misfit}`);
  const docSha256 = sha256Hex(utf8(doc.csv));
  const series = SERIES.US_PAYEMS_CHG.id;
  const { label, period, releasedAt } = doc;
  ctx.log(
    `${series} ${period} ${label} = ${ex.value}K (attested-only, ALFRED vintage ${ex.vintage})`,
  );
  const outcome = await proposeAttestedOnly(
    ctx,
    { series, period, label, value: ex.value, releasedAt, docSha256, extractor: ex.extractor },
    doc.sourceUrl,
  );
  return { outcome, value: ex.value, docSha256 };
}

/**
 * A hurricane's pressure at landfall from one of the National Hurricane Center's documents, for
 * NHC_LANDFALL_MB.
 */
export async function proposeLandfall(
  ctx: OpsContext,
  bytes: Uint8Array,
  sourceUrl: string,
): Promise<ProposeOutcome> {
  const ex = await extractLandfall(bytes);
  if (!ex.ok) throw new RefusedError(`${sourceUrl}: ${ex.reason}`);
  const series = SERIES.NHC_LANDFALL_MB.id;
  ctx.log(`${series} ${ex.storm} ${ex.label} = ${ex.value} mb (attested-only)`);
  return proposeAttestedOnly(ctx, { ...ex, series, docSha256: sha256Hex(bytes) }, sourceUrl);
}

/** One of the two numbers for Paris's highest temperature of a day, for PAR_HIGH_TEMP_C. */
export async function proposeParisHigh(
  ctx: OpsContext,
  which: Pick<ParisDocument, "period" | "label">,
  file: Uint8Array,
  sourceUrl: string,
): Promise<ProposeOutcome> {
  const x = parisFigure(which, file, sourceUrl, ctx.root);
  ctx.log(`${x.series} ${x.period} ${x.label} = ${scaled(x.value, 1)}°C (attested-only)`);
  return proposeAttestedOnly(ctx, x, sourceUrl);
}

/** A city's highest temperature of one day, from one of the weather service's reports. */
export async function proposeDailyHigh(
  ctx: OpsContext,
  series: string,
  { url, ...report }: WeatherReport,
): Promise<ProposeOutcome> {
  const { period, label, value } = report;
  ctx.log(`${series} ${period} ${label} = ${value}°F (attested-only), ${url}`);
  return proposeAttestedOnly(ctx, { ...report, series }, url);
}
