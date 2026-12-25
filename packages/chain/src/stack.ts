/**
 * Deploys and configures a First Print stack: wasm uploads, the oracle, market
 * and feed contracts, the series registry, markets, notes and swaps. Every step checks the
 * deployment file (and, where it can, the chain) first, so a rerun after a
 * failure continues where the last run stopped instead of deploying twice.
 */
import { bytesToHex, sha256, SERIES, type SeriesDefinition } from "@first-print/core";
import type { Policy, Side, Terms } from "@first-print/bindings/market";
import type { Terms as NoteTerms } from "@first-print/bindings/note";
import type { Resolution } from "@first-print/bindings/oracle";
import type { Terms as SwapTerms } from "@first-print/bindings/swap";
import type { Keypair } from "@stellar/stellar-sdk";
import { FeedClient, MarketClient, NoteClient, OracleClient, SwapClient, marketClient, noteClient, oracleClient, swapClient } from "./clients";
import type { DeploymentFile, MarketRecord, NoteRecord, SwapRecord } from "./deployments";
import { ATTESTOR_THRESHOLD, type Keys } from "./keys";
import type { Net } from "./network";
import { askUntil, clientOptions, ContractCallError, ensureNativeSac, fund, nativeSac, read, send, uploadWasm } from "./tx";

export interface OracleParams {
  challengeWindow: bigint;
  bondAmount: bigint;
  asOfGrace: bigint;
}

/** The live oracle (PLAN C17): a one-hour challenge window, a 10 XLM bond, and AsOf answers two days after their date. */
export const LIVE_PARAMS: OracleParams = { challengeWindow: 3600n, bondAmount: 100_000_000n, asOfGrace: 172_800n };
/** The demo uses a 30 s window so a whole cycle runs in minutes. */
export const DEMO_PARAMS: OracleParams = { challengeWindow: 30n, bondAmount: 100_000_000n, asOfGrace: 172_800n };

type Log = (msg: string) => void;

export async function fundAccounts(net: Net, keys: Keys, roles: readonly string[], log: Log): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const role of roles) {
    const pk = keys.publicKey(role);
    const r = await fund(net, pk);
    log(`account ${role} ${pk}: ${r}`);
    out[role] = pk;
  }
  return out;
}

/** Uploads a contract's code unless the deployment file already has it; returns its hash. */
async function uploadOnce(opts: { net: Net; kp: Keypair; file: DeploymentFile; name: string; code: Uint8Array; log: Log }): Promise<string> {
  const { net, kp, file, name, code, log } = opts;
  const wasm = (file.data.wasm ??= {});
  const hash = bytesToHex(sha256(code));
  const known = wasm[name];
  if (known) {
    if (known.sha256 !== hash) {
      throw new Error(`${file.path} was deployed from ${name} wasm ${known.sha256}, but the build is ${hash}; refusing to mix`);
    }
    log(`${name} wasm ${hash}: already uploaded`);
    return hash;
  }
  const { wasmHash, record } = await uploadWasm(net, kp, code, `upload ${name} wasm`);
  wasm[name] = { sha256: wasmHash, upload_tx: record.hash };
  file.record(record);
  log(`${name} wasm ${wasmHash}: uploaded in ${record.hash}`);
  return wasmHash;
}

export async function deployStack(opts: {
  net: Net;
  keys: Keys;
  file: DeploymentFile;
  wasm: { oracle: Uint8Array; market: Uint8Array };
  params: OracleParams;
  series: readonly SeriesDefinition[];
  log: Log;
}): Promise<{ oracle: string; market: string }> {
  const { net, keys, file, params, log } = opts;
  const admin = keys.keypair("admin");
  const d = file.data;
  const hashes = {
    oracle: await uploadOnce({ net, kp: admin, file, name: "oracle", code: opts.wasm.oracle, log }),
    market: await uploadOnce({ net, kp: admin, file, name: "market", code: opts.wasm.market, log }),
  };

  d.contracts ??= {};
  const sac = await ensureNativeSac(net, admin);
  d.native_sac = sac.id;
  if (sac.record) {
    file.record(sac.record);
    log(`native XLM asset contract ${sac.id}: deployed in ${sac.record.hash}`);
  }
  if (!d.contracts.oracle) {
    const attestors = keys.attestorPublicKeys();
    const { record, result } = await send(
      net,
      "deploy oracle",
      OracleClient.deploy(
        {
          admin: admin.publicKey(),
          attestors,
          threshold: ATTESTOR_THRESHOLD,
          challenge_window: params.challengeWindow,
          bond_token: d.native_sac,
          bond_amount: params.bondAmount,
          as_of_grace: params.asOfGrace,
        },
        { ...clientOptions(net, admin), wasmHash: hashes.oracle, format: "hex" },
      ),
    );
    d.attestors = { threshold: ATTESTOR_THRESHOLD, public_keys_hex: attestors.map(bytesToHex) };
    d.contracts.oracle = {
      id: result.options.contractId,
      deploy_tx: record.hash,
      challenge_window: Number(params.challengeWindow),
      bond_amount: params.bondAmount.toString(),
      as_of_grace: Number(params.asOfGrace),
    };
    file.record(record);
    log(`oracle ${d.contracts.oracle.id}: deployed in ${record.hash}`);
  } else {
    log(`oracle ${d.contracts.oracle.id}: already deployed`);
  }

  if (!d.contracts.market) {
    const { record, result } = await send(
      net,
      "deploy market",
      MarketClient.deploy(
        { oracle: d.contracts.oracle.id, token: d.native_sac },
        { ...clientOptions(net, admin), wasmHash: hashes.market, format: "hex" },
      ),
    );
    d.contracts.market = { id: result.options.contractId, deploy_tx: record.hash };
    file.record(record);
    log(`market ${d.contracts.market.id}: deployed in ${record.hash}`);
  } else {
    log(`market ${d.contracts.market.id}: already deployed`);
  }

  await registerSeries({ net, admin, file, series: opts.series, log });
  return { oracle: d.contracts.oracle.id, market: d.contracts.market.id };
}

/** Registers each series that the oracle doesn't have yet. Safe to rerun. */
export async function registerSeries(opts: { net: Net; admin: Keypair; file: DeploymentFile; series: readonly SeriesDefinition[]; log: Log }) {
  const { net, admin, file, log } = opts;
  const d = file.data;
  d.series ??= [];
  const oracle = oracleClient(net, file.require("contracts").oracle!.id, admin);
  for (const s of opts.series) {
    if (d.series.some((x) => x.id === s.id)) {
      log(`series ${s.id}: already registered`);
      continue;
    }
    const onChain = await read(`series ${s.id}`, oracle.series({ id: s.id })).then(
      () => true,
      (e: unknown) => {
        if (e instanceof ContractCallError && e.contractError === "SeriesUnknown") return false;
        throw e;
      },
    );
    if (onChain) {
      // Registered by a run that stopped before saving; the transaction is in that run's log.
      d.series.push({ id: s.id, unit: s.unit, scale: s.scale, labels: [...s.labels] });
      file.save();
      log(`series ${s.id}: found on chain, transaction not recorded here`);
      continue;
    }
    const { record } = await send(
      net,
      `register ${s.id}`,
      oracle.register_series({ series: s.id, unit: s.unit, scale: s.scale, labels: [...s.labels] }),
    );
    d.series.push({ id: s.id, unit: s.unit, scale: s.scale, labels: [...s.labels], tx: record.hash });
    file.record(record);
    log(`series ${s.id}: registered in ${record.hash}`);
  }
}

/** Deploys the feed that shows one of the oracle's series as a SEP-40 price feed (once). */
export async function deployFeed(opts: {
  net: Net;
  keys: Keys;
  file: DeploymentFile;
  wasm: Uint8Array;
  series: string;
  firstPeriod: number;
  log: Log;
}): Promise<{ id: string; deploy_tx: string }> {
  const { net, keys, file, series, firstPeriod, log } = opts;
  const contracts = file.require("contracts");
  if (contracts.feed) {
    log(`feed ${contracts.feed.id}: already deployed`);
    return contracts.feed;
  }
  const admin = keys.keypair("admin");
  const wasmHash = await uploadOnce({ net, kp: admin, file, name: "feed", code: opts.wasm, log });
  const { record, result } = await send(
    net,
    "deploy feed",
    FeedClient.deploy({ oracle: contracts.oracle!.id, series, first_period: firstPeriod }, { ...clientOptions(net, admin), wasmHash, format: "hex" }),
  );
  contracts.feed = { id: result.options.contractId, deploy_tx: record.hash, series, first_period: firstPeriod };
  file.record(record);
  log(`feed ${contracts.feed.id}: deployed in ${record.hash}`);
  return contracts.feed;
}

export interface MarketSpec {
  name: string;
  question: string;
  series: string;
  period: number;
  policy: Policy;
  cmp: "Gt" | "Gte" | "Lt" | "Lte";
  threshold: bigint;
  scale: number;
  bettingClosesAt: bigint;
  resolveBy: bigint;
  bets: Array<{ role: string; side: "Yes" | "No"; amount: bigint }>;
}

export function policyText(p: Policy): string {
  if (p.tag === "Label") return `Label(${p.values[0]})`;
  if (p.tag === "AsOf") return `AsOf(${p.values[0]})`;
  return "FirstPrint";
}

/** Creates the market (once), then places each bet that the file does not already hold, one per role, at the same time. */
export async function openMarket(opts: {
  net: Net;
  keys: Keys;
  file: DeploymentFile;
  spec: MarketSpec;
  creatorRole?: string;
  log: Log;
}): Promise<MarketRecord> {
  const { net, keys, file, spec, log } = opts;
  const d = file.data;
  const contracts = file.require("contracts");
  const marketId = contracts.market!.id;
  let m = d.markets.find((x) => x.name === spec.name);
  if (!m) {
    const creator = keys.keypair(opts.creatorRole ?? "admin");
    const terms: Terms = {
      oracle: contracts.oracle!.id,
      series: spec.series,
      period: spec.period,
      policy: spec.policy,
      cmp: { tag: spec.cmp, values: undefined },
      threshold: spec.threshold,
      scale: spec.scale,
      token: d.native_sac ?? nativeSac(net),
      betting_closes_at: spec.bettingClosesAt,
      resolve_by: spec.resolveBy,
      question: spec.question,
    };
    const { record, result } = await send(
      net,
      `create market ${spec.name}`,
      marketClient(net, marketId, creator).create({ creator: creator.publicKey(), terms }),
    );
    const id = unwrapId(result);
    m = {
      name: spec.name,
      id: Number(id),
      question: spec.question,
      series: spec.series,
      period: spec.period,
      policy: policyText(spec.policy),
      cmp: spec.cmp,
      threshold: spec.threshold.toString(),
      betting_closes_at: Number(spec.bettingClosesAt),
      resolve_by: Number(spec.resolveBy),
      create_tx: record.hash,
      bets: [],
      claims: [],
    };
    d.markets.push(m);
    file.record(record);
    log(`market ${spec.name}: created as #${id} in ${record.hash}`);
  } else {
    log(`market ${spec.name}: already created as #${m.id}`);
  }

  const { id, bets } = m;
  await Promise.all(
    spec.bets.map(async (b) => {
      if (bets.some((x) => x.role === b.role)) return log(`bet ${b.role}: already placed`);
      const user = keys.keypair(b.role);
      const side: Side = { tag: b.side, values: undefined };
      const { record } = await send(
        net,
        `bet ${b.role} ${b.side} on ${spec.name}`,
        marketClient(net, marketId, user).bet({ user: user.publicKey(), id: BigInt(id), side, amount: b.amount }),
      );
      bets.push({ role: b.role, side: b.side, amount: b.amount.toString(), tx: record.hash });
      bets.sort((x, y) => spec.bets.findIndex((s) => s.role === x.role) - spec.bets.findIndex((s) => s.role === y.role));
      file.record(record);
      log(`bet ${b.role} ${b.side} ${b.amount} stroops: ${record.hash}`);
    }),
  );
  return m;
}

function unwrapId(r: unknown): bigint {
  const v = r && typeof r === "object" && "unwrap" in r ? (r as { unwrap(): unknown }).unwrap() : r;
  if (typeof v !== "bigint") throw new Error(`market id was not returned (${String(v)})`);
  return v;
}

export interface NoteSpec {
  name: string;
  period: number;
  policy: Policy;
  baseBps: bigint;
  capBps: bigint;
  principal: bigint;
  fallbackAt: bigint;
}

/** Deploys a GDP-linked note (once). Its constructor takes the largest coupon from the `issuer` account. */
export async function issueNote(opts: {
  net: Net;
  keys: Keys;
  file: DeploymentFile;
  wasm: Uint8Array;
  spec: NoteSpec;
  log: Log;
}): Promise<NoteRecord> {
  const { net, keys, file, spec, log } = opts;
  const notes = (file.data.notes ??= []);
  const known = notes.find((n) => n.name === spec.name);
  if (known) {
    log(`note ${spec.name}: already issued as ${known.id}`);
    return known;
  }
  const issuer = keys.keypair("issuer");
  const wasmHash = await uploadOnce({ net, kp: issuer, file, name: "note", code: opts.wasm, log });
  const terms: NoteTerms = {
    oracle: file.require("contracts").oracle!.id,
    period: spec.period,
    policy: spec.policy,
    base_bps: spec.baseBps,
    cap_bps: spec.capBps,
    principal: spec.principal,
    token: file.data.native_sac ?? nativeSac(net),
    issuer: issuer.publicKey(),
    holder: keys.publicKey("holder"),
    fallback_at: spec.fallbackAt,
  };
  const { record, result } = await send(
    net,
    `issue note ${spec.name}`,
    NoteClient.deploy({ terms }, { ...clientOptions(net, issuer), wasmHash, format: "hex" }),
  );
  const note: NoteRecord = {
    name: spec.name,
    id: result.options.contractId,
    series: SERIES.US_REAL_GDP_SAAR.id,
    period: spec.period,
    policy: policyText(spec.policy),
    base_bps: Number(spec.baseBps),
    cap_bps: Number(spec.capBps),
    principal: spec.principal.toString(),
    fallback_at: Number(spec.fallbackAt),
    issue_tx: record.hash,
  };
  notes.push(note);
  file.record(record);
  log(`note ${spec.name}: issued as ${note.id} in ${record.hash}`);
  return note;
}

function readyAnswer(who: string, r: Resolution): { label: string; value: string } {
  if (r.tag !== "Ready") throw new Error(`${who}: the oracle answers ${r.tag}`);
  return { label: r.values[1], value: r.values[0].toString() };
}

/** Pays a note's coupon (once) and records the oracle's answer behind it. Anyone may send it; here the admin does. */
export async function payNote(opts: { net: Net; keys: Keys; file: DeploymentFile; note: NoteRecord; policy: Policy; log: Log }): Promise<NoteRecord> {
  const { net, keys, file, note, policy, log } = opts;
  if (note.pay) return note;
  const admin = keys.keypair("admin");
  const oracle = oracleClient(net, file.require("contracts").oracle!.id, admin);
  const client = noteClient(net, note.id, admin);
  const answer = readyAnswer(note.name, await read("resolve", oracle.resolve({ series: note.series, period: note.period, policy })));
  const couponBps = await read("coupon_bps", client.coupon_bps());
  const { record } = await send(net, `pay note ${note.name}`, client.pay());
  const payout = await askUntil(() => read("payout", client.payout()), (p) => p !== undefined);
  if (payout?.holder_held !== 0n) throw new Error(`note ${note.name}: the holder didn't get the coupon in ${record.hash}`);
  note.pay = {
    answer,
    coupon_bps: Number(couponBps),
    amount: payout.coupon.toString(),
    tx: record.hash,
  };
  file.record(record);
  log(`note ${note.name}: paid ${payout.coupon} stroops in ${record.hash}`);
  return note;
}

export interface SwapSpec {
  name: string;
  period: number;
  from: Policy;
  to: Policy;
  /** Account roles. */
  long: string;
  short: string;
  notional: bigint;
  capBps: bigint;
  fallbackAt: bigint;
}

/** Opens a swap on a revision (once), deploying the swap contract first if the file has none. Both sides sign. */
export async function openSwap(opts: {
  net: Net;
  keys: Keys;
  file: DeploymentFile;
  wasm: Uint8Array;
  spec: SwapSpec;
  log: Log;
}): Promise<SwapRecord> {
  const { net, keys, file, spec, log } = opts;
  const contracts = file.require("contracts");
  const swaps = (file.data.swaps ??= []);
  const known = swaps.find((s) => s.name === spec.name);
  if (known) {
    log(`swap ${spec.name}: already open as #${known.id}`);
    return known;
  }
  if (!contracts.swap) {
    const admin = keys.keypair("admin");
    const wasmHash = await uploadOnce({ net, kp: admin, file, name: "swap", code: opts.wasm, log });
    const { record, result } = await send(net, "deploy swap", SwapClient.deploy({ ...clientOptions(net, admin), wasmHash, format: "hex" }));
    contracts.swap = { id: result.options.contractId, deploy_tx: record.hash };
    file.record(record);
    log(`swap contract ${contracts.swap.id}: deployed in ${record.hash}`);
  }
  const long = keys.keypair(spec.long);
  const short = keys.keypair(spec.short);
  const terms: SwapTerms = {
    oracle: contracts.oracle!.id,
    period: spec.period,
    from: spec.from,
    to: spec.to,
    long: long.publicKey(),
    short: short.publicKey(),
    notional: spec.notional,
    cap_bps: spec.capBps,
    token: file.data.native_sac ?? nativeSac(net),
    fallback_at: spec.fallbackAt,
  };
  const { record, result } = await send(net, `open swap ${spec.name}`, swapClient(net, contracts.swap.id, long).open({ terms }), [short]);
  const swap: SwapRecord = {
    name: spec.name,
    id: Number(unwrapId(result)),
    series: SERIES.US_REAL_GDP_SAAR.id,
    period: spec.period,
    from: policyText(spec.from),
    to: policyText(spec.to),
    long: spec.long,
    short: spec.short,
    notional: spec.notional.toString(),
    cap_bps: Number(spec.capBps),
    fallback_at: Number(spec.fallbackAt),
    open_tx: record.hash,
  };
  swaps.push(swap);
  file.record(record);
  log(`swap ${spec.name}: open as #${swap.id} in ${record.hash}`);
  return swap;
}

/** Settles a swap (once) and records both answers behind it. Anyone may send it; here the admin does. */
export async function settleSwap(opts: { net: Net; keys: Keys; file: DeploymentFile; swap: SwapRecord; from: Policy; to: Policy; log: Log }): Promise<SwapRecord> {
  const { net, keys, file, swap, log } = opts;
  if (swap.settle) return swap;
  const contracts = file.require("contracts");
  const admin = keys.keypair("admin");
  const oracle = oracleClient(net, contracts.oracle!.id, admin);
  const ask = async (policy: Policy) =>
    readyAnswer(swap.name, await read("resolve", oracle.resolve({ series: swap.series, period: swap.period, policy })));
  const client = swapClient(net, contracts.swap!.id, admin);
  const id = BigInt(swap.id);
  const [from, to, revisionBps] = await Promise.all([ask(opts.from), ask(opts.to), read("revision_bps", client.revision_bps({ id }))]);
  const { record } = await send(net, `settle swap ${swap.name}`, client.settle({ id }));
  const { paid: amount, long_held, short_held } = await askUntil(() => read("swap", client.swap({ id })), (s) => s.paid !== undefined);
  if (typeof amount !== "bigint" || long_held + short_held !== 0n) throw new Error(`swap ${swap.name}: not paid out in ${record.hash}`);
  swap.settle = { from, to, revision_bps: Number(revisionBps), amount: amount.toString(), tx: record.hash };
  file.record(record);
  log(`swap ${swap.name}: ${amount} stroops to the long side in ${record.hash}`);
  return swap;
}
