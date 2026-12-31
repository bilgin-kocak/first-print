/**
 * Stellar Hedge is a yes/no market that another author wrote for token prices.
 * The demo deploys its published code unchanged (fixtures/third-party/stellar-hedge),
 * gives its price guard the feed as a source, and has it settle one question on
 * two estimates. What it knows of GDP is what SEP-40's `lastprice` tells it.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { bytesToHex, sha256 } from "@first-print/core";
import { contract, type Keypair } from "@stellar/stellar-sdk";
import type { DeploymentFile } from "./deployments";
import type { Keys } from "./keys";
import type { Net } from "./network";
import type { HedgeRecord } from "./records";
import {
  askUntil,
  clientOptions,
  deployContract,
  ledgerTime,
  read,
  registerErrorNames,
  rpcServer,
  send,
  uploadWasm,
} from "./tx";

/** fixtures/third-party/<project>/source.json: where another author's contracts came from. */
export interface ThirdPartySource {
  project: string;
  author: string;
  site: string;
  repo: string;
  /**
   * What the repo held when we read it. The code below is what its author published on testnet; we
   * didn't rebuild it.
   */
  commit: string;
  license: string;
  retrieved_at: string;
  contracts: Array<{ file: string; testnet_id: string; sha256: string }>;
}

/**
 * Its author's defaults, except that staking may close 30 s before a market resolves instead of
 * five minutes.
 */
const MARKET_CONFIG = {
  resolve_window: 3600n,
  price_tolerance: 600n,
  min_lock_gap: 30n,
  max_horizon: 400n * 86_400n,
};
/**
 * The author's settings for a Reflector source. The feed is the only source here, so one is enough.
 */
const SOURCE = { max_age: 900n, min_sources: 1, max_spread_bps: 50 };

type Call<T> = Promise<contract.AssembledTransaction<T>>;
type Case<T extends string> = { tag: T; values?: undefined };

interface GuardCalls {
  add_asset(a: {
    asset: string;
    config: {
      sources: Array<{
        source: { tag: "Reflector"; values: [feed: string, asset: string] };
        max_age: bigint;
      }>;
      min_sources: number;
      max_spread_bps: number;
    };
  }): Call<unknown>;
}

interface MarketCalls {
  create(a: {
    creator: string;
    asset: string;
    threshold: bigint;
    direction: Case<"Above" | "Below">;
    lock_time: bigint;
    resolve_time: bigint;
  }): Call<contract.Result<bigint>>;
  deposit(a: { user: string; id: bigint; side: Case<"Yes" | "No">; amount: bigint }): Call<unknown>;
  resolve(a: { id: bigint }): Call<unknown>;
  get_market(a: { id: bigint }): Call<
    contract.Result<{
      status: Case<"Open" | "ResolvedYes" | "ResolvedNo" | "Void">;
      settle_price: bigint;
    }>
  >;
  claimable(a: { id: bigint; user: string }): Call<bigint>;
  claim(a: { user: string; id: bigint }): Call<unknown>;
}

async function client<T>(net: Net, contractId: string, kp?: Keypair): Promise<contract.Client & T> {
  const c = await contract.Client.from<T>({ contractId, ...clientOptions(net, kp) });
  registerErrorNames(
    contractId,
    Object.fromEntries(c.spec.errorCases().map((e) => [e.value, { message: e.name.toString() }])),
  );
  return c;
}

/**
 * Deploys one of its two contracts. Its author uploaded the code to testnet; a local network needs
 * it first.
 */
async function deploy(opts: {
  net: Net;
  kp: Keypair;
  file: DeploymentFile;
  root: string;
  name: "price_guard" | "market";
  args: object;
}) {
  const { net, kp, file, root, name, args } = opts;
  const code = new Uint8Array(
    readFileSync(join(root, "fixtures/third-party/stellar-hedge", `${name}.wasm`)),
  );
  const wasmHash = bytesToHex(sha256(code));
  const uploaded = await rpcServer(net)
    .getContractWasmByHash(wasmHash, "hex")
    .then(
      () => true,
      (e: { code?: number }) => {
        if (e.code === 404) return false;
        throw e;
      },
    );
  if (!uploaded) file.record((await uploadWasm(net, kp, code, `hedge upload ${name}`)).record);
  const { id, record } = await deployContract(
    net,
    `hedge deploy ${name}`,
    contract.Client.deploy(args, { ...clientOptions(net, kp), wasmHash, format: "hex" }),
  );
  file.record(record);
  return { id, wasm_sha256: wasmHash, deploy_tx: record.hash };
}

export interface HedgeSpec {
  /** Names in the feed, such as `20263_SECOND`: one market on each. */
  assets: string[];
  /** YES wins above it. 14 decimals. */
  threshold: bigint;
  stakes: Array<{ role: string; side: "Yes" | "No"; amount: bigint }>;
}

/** Deploys the guard and the market, and opens and funds one market for each asset. */
export async function openHedge(opts: {
  net: Net;
  keys: Keys;
  file: DeploymentFile;
  root: string;
  spec: HedgeSpec;
  log: (msg: string) => void;
}): Promise<HedgeRecord> {
  const { net, keys, file, root, spec, log } = opts;
  const kp = keys.keypair("admin");
  const feed = file.contract("feed").id;
  const guard = await deploy({
    net,
    kp,
    file,
    root,
    name: "price_guard",
    args: { admin: kp.publicKey() },
  });
  const market = await deploy({
    net,
    kp,
    file,
    root,
    name: "market",
    args: { config: { ...MARKET_CONFIG, guard: guard.id, token: file.require("native_sac") } },
  });
  log(`Stellar Hedge: price guard ${guard.id}, market ${market.id}`);
  const hedge: HedgeRecord = { guard, market, threshold: spec.threshold.toString(), markets: [] };
  file.data.hedge = hedge;

  const guardClient = await client<GuardCalls>(net, guard.id, kp);
  const { max_age, ...rules } = SOURCE;
  const added = new Map<string, string>();
  for (const asset of spec.assets) {
    const config = {
      ...rules,
      sources: [
        {
          source: { tag: "Reflector" as const, values: [feed, asset] as [string, string] },
          max_age,
        },
      ],
    };
    const { record } = await send(
      net,
      `hedge add_asset ${asset}`,
      guardClient.add_asset({ asset, config }),
    );
    file.record(record);
    added.set(asset, record.hash);
  }

  const marketClient = await client<MarketCalls>(net, market.id, kp);
  const lock = BigInt((await ledgerTime(net)) + 120);
  for (const asset of spec.assets) {
    const times = { lock_time: lock, resolve_time: lock + MARKET_CONFIG.min_lock_gap };
    const { record, result } = await send(
      net,
      `hedge create ${asset}`,
      marketClient.create({
        creator: kp.publicKey(),
        asset,
        threshold: spec.threshold,
        direction: { tag: "Above" },
        ...times,
      }),
    );
    hedge.markets.push({
      id: Number(result),
      asset,
      resolves_from: Number(times.resolve_time),
      add_asset_tx: added.get(asset)!,
      create_tx: record.hash,
      stakes: [],
      claims: [],
    });
    file.record(record);
  }
  await Promise.all(
    spec.stakes.map(async ({ role, side, amount }) => {
      const user = keys.keypair(role);
      const c = await client<MarketCalls>(net, market.id, user);
      for (const m of hedge.markets) {
        const { record } = await send(
          net,
          `hedge deposit ${side} on ${m.asset}`,
          c.deposit({ user: user.publicKey(), id: BigInt(m.id), side: { tag: side }, amount }),
        );
        m.stakes.push({ role, side, amount: amount.toString(), tx: record.hash });
        file.record(record);
      }
    }),
  );
  return hedge;
}

/**
 * Resolves each market from the feed and claims for the winners. Anyone may resolve; here the admin
 * does.
 */
export async function settleHedge(opts: {
  net: Net;
  keys: Keys;
  file: DeploymentFile;
  log: (msg: string) => void;
}): Promise<HedgeRecord> {
  const { net, keys, file, log } = opts;
  const hedge = file.require("hedge");
  const c = await client<MarketCalls>(net, hedge.market.id, keys.keypair("admin"));
  for (const m of hedge.markets) {
    const id = BigInt(m.id);
    const { record } = await send(net, `hedge resolve ${m.asset}`, c.resolve({ id }));
    const { status, settle_price } = await askUntil(
      () => read("get_market", c.get_market({ id })),
      (r) => r.status.tag !== "Open",
    );
    m.resolve = { status: status.tag, price: settle_price.toString(), tx: record.hash };
    file.record(record);
    log(
      `Stellar Hedge market #${m.id} on ${m.asset}: ${status.tag} at ${settle_price} in ${record.hash}`,
    );
    for (const { role } of m.stakes) {
      const user = keys.keypair(role);
      const amount = await read("claimable", c.claimable({ id, user: user.publicKey() }));
      if (amount === 0n) continue;
      const own = await client<MarketCalls>(net, hedge.market.id, user);
      const { record: claimed } = await send(
        net,
        `hedge claim ${m.asset} for ${role}`,
        own.claim({ user: user.publicKey(), id }),
      );
      m.claims.push({ role, amount: amount.toString(), tx: claimed.hash });
      file.record(claimed);
    }
  }
  return hedge;
}
