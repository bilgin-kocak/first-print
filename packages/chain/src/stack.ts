/**
 * Deploys and configures a First Print stack: wasm uploads, the oracle and
 * market contracts, the series registry and markets. Every step checks the
 * deployment file (and, where it can, the chain) first, so a rerun after a
 * failure continues where the last run stopped instead of deploying twice.
 */
import { bytesToHex, sha256, SERIES } from "@first-print/core";
import type { Policy, Side, Terms } from "@first-print/bindings/market";
import type { Keypair } from "@stellar/stellar-sdk";
import { MarketClient, OracleClient, marketClient, oracleClient } from "./clients";
import type { DeploymentFile, MarketRecord } from "./deployments";
import { ATTESTOR_THRESHOLD, type Keys } from "./keys";
import type { Net } from "./network";
import { clientOptions, ContractCallError, ensureNativeSac, fund, nativeSac, read, send, uploadWasm } from "./tx";

export interface OracleParams {
  challengeWindow: bigint;
  bondAmount: bigint;
  asOfGrace: bigint;
}

/** SPEC §6.2 defaults: a one-hour challenge window, a 10 XLM bond, 48 h AsOf grace. */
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

export async function deployStack(opts: {
  net: Net;
  keys: Keys;
  file: DeploymentFile;
  wasm: { oracle: Uint8Array; market: Uint8Array };
  params: OracleParams;
  log: Log;
}): Promise<{ oracle: string; market: string }> {
  const { net, keys, file, params, log } = opts;
  const admin = keys.keypair("admin");
  const d = file.data;
  d.wasm ??= {};

  const hashes: Record<string, string> = {};
  for (const name of ["oracle", "market"] as const) {
    const code = opts.wasm[name];
    const hash = bytesToHex(sha256(code));
    const known = d.wasm[name];
    if (known) {
      if (known.sha256 !== hash) {
        throw new Error(`${file.path} was deployed from ${name} wasm ${known.sha256}, but the build is ${hash}; refusing to mix`);
      }
      log(`${name} wasm ${hash}: already uploaded`);
    } else {
      const { wasmHash, record } = await uploadWasm(net, admin, code, `upload ${name} wasm`);
      d.wasm[name] = { sha256: wasmHash, upload_tx: record.hash };
      file.record(record);
      log(`${name} wasm ${wasmHash}: uploaded in ${record.hash}`);
    }
    hashes[name] = hash;
  }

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
        { ...clientOptions(net, admin), wasmHash: hashes.oracle!, format: "hex" },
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
        { ...clientOptions(net, admin), wasmHash: hashes.market!, format: "hex" },
      ),
    );
    d.contracts.market = { id: result.options.contractId, deploy_tx: record.hash };
    file.record(record);
    log(`market ${d.contracts.market.id}: deployed in ${record.hash}`);
  } else {
    log(`market ${d.contracts.market.id}: already deployed`);
  }

  await registerSeries({ net, admin, file, log });
  return { oracle: d.contracts.oracle.id, market: d.contracts.market.id };
}

async function registerSeries(opts: { net: Net; admin: Keypair; file: DeploymentFile; log: Log }) {
  const { net, admin, file, log } = opts;
  const d = file.data;
  d.series ??= [];
  const oracle = oracleClient(net, file.require("contracts").oracle!.id, admin);
  for (const s of Object.values(SERIES)) {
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

/** Creates the market (once) and places each bet that the file does not already hold. */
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

  for (const b of spec.bets) {
    if (m.bets.some((x) => x.role === b.role)) {
      log(`bet ${b.role}: already placed`);
      continue;
    }
    const user = keys.keypair(b.role);
    const side: Side = { tag: b.side, values: undefined };
    const { record } = await send(
      net,
      `bet ${b.role} ${b.side} on ${spec.name}`,
      marketClient(net, marketId, user).bet({ user: user.publicKey(), id: BigInt(m.id), side, amount: b.amount }),
    );
    m.bets.push({ role: b.role, side: b.side, amount: b.amount.toString(), tx: record.hash });
    file.record(record);
    log(`bet ${b.role} ${b.side} ${b.amount} stroops: ${record.hash}`);
  }
  return m;
}

function unwrapId(r: unknown): bigint {
  const v = r && typeof r === "object" && "unwrap" in r ? (r as { unwrap(): unknown }).unwrap() : r;
  if (typeof v !== "bigint") throw new Error(`market id was not returned (${String(v)})`);
  return v;
}
