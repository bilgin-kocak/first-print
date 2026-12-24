/**
 * Operations shared by `pnpm live` and `pnpm demo`: propose a document
 * through the full pipeline and record it, settle markets and claim.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  EXPLORER,
  SERIES,
  checkPayemsLabel,
  extractPayemsChange,
  sha256Hex,
  utf8,
  type OfficialPosting,
} from "@first-print/core";
import { extractLandfall, type GdpExtraction, type ReleaseFigure } from "@first-print/core/extract";
import {
  ContractCallError,
  marketClient,
  read,
  send,
  type DeploymentFile,
  type Keys,
  type MarketRecord,
  type Net,
  type TxRecord,
} from "@first-print/chain";
import { type AttestedFigure, attestedOnlyVintage, gdpVintage } from "./attest";
import { repoRoot } from "./fixtures";
import { prepareGdp } from "./pipeline";
import { proposeVintage, type ProposeOutcome } from "./propose";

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
export const showJson = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, Math.max(0, ms)));

function sourceUrlFor(root: string, docSha256: string): string | undefined {
  const index = JSON.parse(readFileSync(join(root, "fixtures/bea/index.json"), "utf8")) as {
    entries: Array<{ sha256: string; url: string }>;
  };
  return index.entries.find((e) => e.sha256 === docSha256)?.url;
}

/** Hash → posting → Horizon re-check → extraction → attest → propose, then record it. One figure per call: growth unless told otherwise. */
export async function proposeDocument(
  ctx: OpsContext,
  pdf: Uint8Array,
  opts: { name: string; sourceUrl?: string; postings?: OfficialPosting[]; figure?: ReleaseFigure },
): Promise<{ outcome: ProposeOutcome; extraction: GdpExtraction; docSha256: string; posting: OfficialPosting }> {
  const { file, net, keys, log } = ctx;
  const root = ctx.root ?? repoRoot();
  const oracleId = file.require("contracts").oracle?.id;
  if (!oracleId) throw new Error("deploy first");
  const prep = await prepareGdp(pdf, { horizon: ctx.horizon, root, postings: opts.postings, figure: opts.figure });
  const ex = prep.extraction;
  log(`${opts.name}: ${ex.series} ${ex.label} ${ex.period} = ${ex.valueText}% (${ex.title}); posting ${EXPLORER.pubnetTx(prep.posting.tx_hash)}`);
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
  if (outcome.status === "proposed") {
    file.record(outcome.record);
    file.data.vintages.push({
      series: ex.series,
      period: ex.period,
      label: v.label,
      attempt: outcome.attempt,
      value: v.value.toString(),
      released_at: Number(v.releasedAt),
      doc_sha256: prep.docSha256,
      tier: "GovAnchored",
      commerce_tx: prep.posting.tx_hash,
      source_url: opts.sourceUrl ?? sourceUrlFor(root, prep.docSha256),
      propose_tx: outcome.record.hash,
    });
    file.save();
    if (outcome.record.explorer) log(`explorer: ${outcome.record.explorer}`);
  }
  return { outcome, extraction: ex, docSha256: prep.docSha256, posting: prep.posting };
}

/** Attests a figure that no government hash backs, proposes it and records it. */
async function proposeAttestedOnly(ctx: OpsContext, figure: AttestedFigure, sourceUrl: string): Promise<ProposeOutcome> {
  const { file, net, keys, log } = ctx;
  const oracleId = file.require("contracts").oracle?.id;
  if (!oracleId) throw new Error("deploy first");
  const { series, period, label, value, releasedAt, docSha256 } = figure;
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
  if (outcome.status === "proposed") {
    file.record(outcome.record);
    file.data.vintages.push({
      series,
      period,
      label,
      attempt: outcome.attempt,
      value: value.toString(),
      released_at: releasedAt,
      doc_sha256: docSha256,
      tier: "AttestedOnly",
      source_url: sourceUrl,
      propose_tx: outcome.record.hash,
    });
    file.save();
  }
  return outcome;
}

/**
 * The payroll change of one month from one ALFRED vintage, for US_PAYEMS_CHG.
 * Refuses (throws) if the CSV doesn't extract or the label doesn't fit the vintage.
 */
export async function proposePayems(
  ctx: OpsContext,
  doc: { label: string; period: number; csv: string; releasedAt: number; sourceUrl: string },
): Promise<{ outcome: ProposeOutcome; value: bigint; docSha256: string }> {
  const ex = extractPayemsChange(doc.csv, doc.period);
  if (!ex.ok) throw new Error(`refusing ${doc.sourceUrl}: ${ex.reason}`);
  const misfit = checkPayemsLabel(doc.label, ex.monthsAfter);
  if (misfit) throw new Error(`refusing ${doc.sourceUrl}: ${misfit}`);
  const docSha256 = sha256Hex(utf8(doc.csv));
  const series = SERIES.US_PAYEMS_CHG.id;
  const { label, period, releasedAt } = doc;
  ctx.log(`${series} ${period} ${label} = ${ex.value}K (attested-only, ALFRED vintage ${ex.vintage})`);
  const outcome = await proposeAttestedOnly(ctx, { series, period, label, value: ex.value, releasedAt, docSha256, extractor: ex.extractor }, doc.sourceUrl);
  return { outcome, value: ex.value, docSha256 };
}

/** A hurricane's pressure at landfall from one of the National Hurricane Center's documents, for NHC_LANDFALL_MB. */
export async function proposeLandfall(ctx: OpsContext, bytes: Uint8Array, sourceUrl: string): Promise<ProposeOutcome> {
  const ex = await extractLandfall(bytes);
  if (!ex.ok) throw new Error(`refusing ${sourceUrl}: ${ex.reason}`);
  const series = SERIES.NHC_LANDFALL_MB.id;
  ctx.log(`${series} ${ex.storm} ${ex.label} = ${ex.value} mb (attested-only)`);
  return proposeAttestedOnly(ctx, { ...ex, series, docSha256: sha256Hex(bytes) }, sourceUrl);
}

/**
 * Settles one recorded market (retrying NotReady until `waitUntil`), then
 * claims for every winning bet, or every bet when the market is void.
 */
export async function settleAndClaim(
  ctx: OpsContext,
  m: MarketRecord,
  opts: { waitUntil?: number; settler?: string } = {},
): Promise<"settled" | "not-ready"> {
  const { file, net, keys, log } = ctx;
  const marketId = file.require("contracts").market?.id;
  if (!marketId) throw new Error("deploy first");
  const reader = marketClient(net, marketId);
  while (!m.settle) {
    const before = await read("market", reader.market({ id: BigInt(m.id) }));
    if (before.state.tag !== "Open") {
      m.settle = { state: showJson(before.state), answer: showJson(before.answer) };
      file.save();
      log(`market #${m.id} was already settled by another account: ${m.settle.state}`);
      break;
    }
    try {
      const settler = keys.keypair(opts.settler ?? "admin");
      const { record } = await send(net, `settle market #${m.id}`, marketClient(net, marketId, settler).settle({ id: BigInt(m.id) }));
      file.record(record);
      const after = await read("market", reader.market({ id: BigInt(m.id) }));
      m.settle = { state: showJson(after.state), answer: showJson(after.answer), tx: record.hash };
      file.save();
      log(`market #${m.id} settled: ${m.settle.state}, oracle answer ${m.settle.answer}; ${txLine(record)}`);
    } catch (e) {
      if (!(e instanceof ContractCallError && e.contractError === "NotReady")) throw e;
      if (!opts.waitUntil || Date.now() + 10_000 > opts.waitUntil) {
        log(`market #${m.id}: not ready to settle yet (NotReady)`);
        return "not-ready";
      }
      await sleep(Math.min(10_000, opts.waitUntil - Date.now()));
    }
  }
  const state = await read("market", reader.market({ id: BigInt(m.id) }));
  const winners = m.bets.filter((b) =>
    state.state.tag === "Void" ? true : state.state.tag === "Resolved" && state.state.values[0].tag === b.side,
  );
  for (const b of winners) {
    if (m.claims.some((c) => c.role === b.role)) continue;
    const user = keys.keypair(b.role);
    const { record, result } = await send(
      net,
      `claim market #${m.id} for ${b.role}`,
      marketClient(net, marketId, user).claim({ user: user.publicKey(), id: BigInt(m.id) }),
    );
    const amount = (result as { unwrap?: () => bigint }).unwrap?.() ?? (result as unknown as bigint);
    m.claims.push({ role: b.role, amount: amount.toString(), tx: record.hash });
    file.record(record);
    log(`${b.role} claimed ${amount} stroops from market #${m.id}; ${txLine(record)}`);
  }
  return "settled";
}
