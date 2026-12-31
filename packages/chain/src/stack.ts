/**
 * Deploys and configures a First Print stack: wasm uploads, the oracle, market and feed contracts
 * and the series registry. Every step checks the deployment file first, so a rerun after a failure
 * continues where the last run stopped. A transaction can also go through although its answer gets
 * lost. Series are therefore looked up on chain too, as markets and bets are (markets.ts). A
 * contract isn't, nor is a note or a swap (notes.ts, swaps.ts): a rerun makes a second one, and the
 * file knows only that.
 */
import { bytesToHex, sha256, type SeriesDefinition } from "@first-print/core";
import type { Keypair } from "@stellar/stellar-sdk";
import { FeedClient, MarketClient, OracleClient, oracleClient } from "./clients";
import type { DeploymentFile } from "./deployments";
import { ATTESTOR_THRESHOLD, type Keys } from "./keys";
import type { Net } from "./network";
import {
  ContractCallError,
  clientOptions,
  deployContract,
  ensureNativeSac,
  fund,
  read,
  send,
  uploadWasm,
} from "./tx";

export interface OracleParams {
  challengeWindow: bigint;
  bondAmount: bigint;
  asOfGrace: bigint;
}

/**
 * The live oracle (PLAN C17): a one-hour challenge window, a 10 XLM bond, and AsOf answers two days
 * after their date.
 */
export const LIVE_PARAMS: OracleParams = {
  challengeWindow: 3600n,
  bondAmount: 100_000_000n,
  asOfGrace: 172_800n,
};
/** The demo uses a 30 s window so a whole cycle runs in minutes. */
export const DEMO_PARAMS: OracleParams = {
  challengeWindow: 30n,
  bondAmount: 100_000_000n,
  asOfGrace: 172_800n,
};

/**
 * An oracle that everybody can sign for (scripts/deploy-open.ts). Nobody will challenge what is on
 * it, so a figure is final from the next ledger on.
 */
export const OPEN_PARAMS: OracleParams = {
  challengeWindow: 1n,
  bondAmount: 100_000_000n,
  asOfGrace: 172_800n,
};

export type Log = (msg: string) => void;

export async function fundAccounts(
  net: Net,
  keys: Keys,
  roles: readonly string[],
  log: Log,
): Promise<Record<string, string>> {
  // Friendbot takes a few seconds for each, so they all ask at once.
  const accounts = await Promise.all(
    roles.map(async (role) => {
      const pk = keys.publicKey(role);
      const r = await fund(net, pk);
      log(`account ${role} ${pk}: ${r}`);
      return [role, pk] as const;
    }),
  );
  return Object.fromEntries(accounts);
}

/** Uploads a contract's code unless the deployment file already has it; returns its hash. */
export async function uploadOnce(opts: {
  net: Net;
  kp: Keypair;
  file: DeploymentFile;
  name: string;
  code: Uint8Array;
  log: Log;
}): Promise<string> {
  const { net, kp, file, name, code, log } = opts;
  const wasm = (file.data.wasm ??= {});
  const hash = bytesToHex(sha256(code));
  const known = wasm[name];
  if (known) {
    if (known.sha256 !== hash) {
      throw new Error(
        `${file.path} was deployed from ${name} wasm ${known.sha256}, but the build is ${hash}; refusing to mix`,
      );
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

/** Deploys the oracle (once), and the native asset's contract that its bonds are paid in. */
export async function deployOracle(opts: {
  net: Net;
  keys: Keys;
  file: DeploymentFile;
  wasm: Uint8Array;
  params: OracleParams;
  log: Log;
}): Promise<string> {
  const { net, keys, file, params, log } = opts;
  const admin = keys.keypair("admin");
  const d = file.data;
  const wasmHash = await uploadOnce({ net, kp: admin, file, name: "oracle", code: opts.wasm, log });
  d.contracts ??= {};
  const sac = await ensureNativeSac(net, admin);
  d.native_sac = sac.id;
  if (sac.record) {
    file.record(sac.record);
    log(`native XLM asset contract ${sac.id}: deployed in ${sac.record.hash}`);
  }
  if (!d.contracts.oracle) {
    const attestors = keys.attestorPublicKeys();
    const { id, record } = await deployContract(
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
        { ...clientOptions(net, admin), wasmHash, format: "hex" },
      ),
    );
    d.attestors = { threshold: ATTESTOR_THRESHOLD, public_keys_hex: attestors.map(bytesToHex) };
    d.contracts.oracle = {
      id,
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
  return d.contracts.oracle.id;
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
  const { net, keys, file, wasm, log } = opts;
  const admin = keys.keypair("admin");
  const oracle = await deployOracle({ ...opts, wasm: wasm.oracle });
  const wasmHash = await uploadOnce({
    net,
    kp: admin,
    file,
    name: "market",
    code: wasm.market,
    log,
  });
  const contracts = file.require("contracts");
  if (!contracts.market) {
    const { id, record } = await deployContract(
      net,
      "deploy market",
      MarketClient.deploy(
        { oracle, token: file.require("native_sac") },
        { ...clientOptions(net, admin), wasmHash, format: "hex" },
      ),
    );
    contracts.market = { id, deploy_tx: record.hash };
    file.record(record);
    log(`market ${id}: deployed in ${record.hash}`);
  } else {
    log(`market ${contracts.market.id}: already deployed`);
  }

  await registerSeries({ net, admin, file, series: opts.series, log });
  return { oracle, market: contracts.market.id };
}

/** Registers each series that the oracle doesn't have yet. Safe to rerun. */
export async function registerSeries(opts: {
  net: Net;
  admin: Keypair;
  file: DeploymentFile;
  series: readonly SeriesDefinition[];
  log: Log;
}) {
  const { net, admin, file, log } = opts;
  const d = file.data;
  d.series ??= [];
  const oracle = oracleClient(net, file.contract("oracle").id, admin);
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
    d.series.push({
      id: s.id,
      unit: s.unit,
      scale: s.scale,
      labels: [...s.labels],
      tx: record.hash,
    });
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
  const { id, record } = await deployContract(
    net,
    "deploy feed",
    FeedClient.deploy(
      { oracle: file.contract("oracle").id, series, first_period: firstPeriod },
      { ...clientOptions(net, admin), wasmHash, format: "hex" },
    ),
  );
  contracts.feed = { id, deploy_tx: record.hash, series, first_period: firstPeriod };
  file.record(record);
  log(`feed ${contracts.feed.id}: deployed in ${record.hash}`);
  return contracts.feed;
}
