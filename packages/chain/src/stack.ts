/**
 * Deploys and configures a First Print stack: the oracle, market and feed contracts and the series
 * registry. Every step checks the deployment file first, so a rerun after a failure continues where
 * the last run stopped (once.ts). A series is looked up on chain too.
 */
import { bytesToHex, type SeriesDefinition } from "@first-print/core";
import type { Keypair } from "@stellar/stellar-sdk";
import { FeedClient, MarketClient, OracleClient, oracleClient } from "./clients";
import type { DeploymentFile } from "./deployments";
import { ATTESTOR_THRESHOLD, type Keys } from "./keys";
import type { Net } from "./network";
import { deployOnce, sameBuild, type Context, type Log } from "./once";
import type { Contracts } from "./records";
import { ContractCallError, ensureNativeSac, fund, read, send } from "./tx";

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

/** Deploys the oracle (once), and the native asset's contract that its bonds are paid in. */
export async function deployOracle(
  opts: Context & { wasm: Uint8Array; params: OracleParams },
): Promise<string> {
  const { net, keys, file, wasm, params, log } = opts;
  const admin = keys.keypair("admin");
  const d = file.data;
  sameBuild(file, "oracle", wasm);
  const sac = await ensureNativeSac(net, admin);
  d.native_sac = sac.id;
  if (sac.record) {
    file.record(sac.record);
    log(`native XLM asset contract ${sac.id}: deployed in ${sac.record.hash}`);
  }
  d.contracts ??= {};
  const attestors = keys.attestorPublicKeys();
  d.attestors ??= { threshold: ATTESTOR_THRESHOLD, public_keys_hex: attestors.map(bytesToHex) };
  const { id } = await deployOnce({
    ...opts,
    kp: admin,
    name: "oracle",
    deploy: (options) =>
      OracleClient.deploy(
        {
          admin: admin.publicKey(),
          attestors,
          threshold: ATTESTOR_THRESHOLD,
          challenge_window: params.challengeWindow,
          bond_token: sac.id,
          bond_amount: params.bondAmount,
          as_of_grace: params.asOfGrace,
        },
        options,
      ),
    also: {
      challenge_window: Number(params.challengeWindow),
      bond_amount: params.bondAmount.toString(),
      as_of_grace: Number(params.asOfGrace),
    },
  });
  return id;
}

export async function deployStack(
  opts: Context & {
    wasm: { oracle: Uint8Array; market: Uint8Array };
    params: OracleParams;
    series: readonly SeriesDefinition[];
  },
): Promise<{ oracle: string; market: string }> {
  const { keys, file, wasm } = opts;
  const admin = keys.keypair("admin");
  sameBuild(file, "market", wasm.market);
  const oracle = await deployOracle({ ...opts, wasm: wasm.oracle });
  const market = await deployOnce({
    ...opts,
    kp: admin,
    name: "market",
    wasm: wasm.market,
    deploy: (options) =>
      MarketClient.deploy({ oracle, token: file.require("native_sac") }, options),
    also: {},
  });
  await registerSeries({ ...opts, admin });
  return { oracle, market: market.id };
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
export function deployFeed(
  opts: Context & { wasm: Uint8Array; series: string; firstPeriod: number },
): Promise<NonNullable<Contracts["feed"]>> {
  const { keys, file, series, firstPeriod } = opts;
  return deployOnce({
    ...opts,
    kp: keys.keypair("admin"),
    name: "feed",
    deploy: (options) =>
      FeedClient.deploy(
        { oracle: file.contract("oracle").id, series, first_period: firstPeriod },
        options,
      ),
    also: { series, first_period: firstPeriod },
  });
}
