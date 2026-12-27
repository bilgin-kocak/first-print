/**
 * What every chapter of `pnpm demo` works with, and how a step gets onto the screen and into the
 * deployment file.
 */
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { Policy } from "@first-print/bindings/oracle";
import { DEFAULT_HORIZON, SERIES, scaled } from "@first-print/core";
import {
  ACCOUNT_ROLES,
  ContractCallError,
  DeploymentFile,
  Keys,
  loadBuiltWasm,
  nativeSac,
  read,
  sendRefused,
  writeNetwork,
  type TxRecord,
} from "@first-print/chain";
import { repoRoot, type OpsContext } from "@first-print/watcher";

export interface Demo extends OpsContext {
  root: string;
  /** The six contracts, as `pnpm build:contracts` left them. */
  wasm: ReturnType<typeof loadBuiltWasm>;
}

export const XLM = 10_000_000n;
/** 0.1% in the price feed's 14 decimals. */
export const FEED_TENTH = 10n ** 13n;
export const GDP = SERIES.US_REAL_GDP_SAAR.id;
export const PAYEMS = SERIES.US_PAYEMS_CHG.id;
/**
 * Q3 2025 has a series of its own: BEA cancelled its advance estimate and gave the later ones other
 * names.
 */
export const Q3_2025 = { series: SERIES.US_GDP_2025Q3.id, period: 20253 };
/**
 * Everybody who signs something: the live deployment's roles, and an issuer and a holder of notes.
 */
export const ROLES = [...ACCOUNT_ROLES, "issuer", "holder"];

export const FIRST_PRINT: Policy = { tag: "FirstPrint", values: undefined };
export const estimate = (label: string): Policy => ({ tag: "Label", values: [label] });
/** The two versions of Q3 2026 that the story is about. */
export const REVISION = { from: FIRST_PRINT, to: estimate("SECOND") };

export const pct = (tenths: string | bigint) => `${scaled(tenths, 1)}%`;
export const bpsPct = (bps: number) => `${(bps / 100).toFixed(2)}%`;
export const jobs = (thousands: bigint) => `${thousands > 0n ? "+" : ""}${thousands}K`;
export const xlm = (stroops: string | bigint) => `${BigInt(stroops) / XLM} XLM`;
export const nowSeconds = () => Math.floor(Date.now() / 1000);

/**
 * Creates the deployment file. The keys are random testnet keys in files: the live seed is never
 * used here.
 */
export function startDemo(): Demo {
  const root = repoRoot();
  const net = writeNetwork();
  const keys = Keys.fromEnv({ root }, { ...process.env, FP_MASTER_SEED: "" });
  const log = (msg: string) => console.log(`  ${new Date().toISOString().slice(11, 19)} ${msg}`);
  console.log(`First Print demo on ${net.name} (${net.rpcUrl})`);
  const wasm = loadBuiltWasm(root, log);
  const file = DeploymentFile.create(
    resolve(root, process.env.FP_DEPLOYMENT ?? `deployments/${net.name}.json`),
    {
      kind: "demo",
      network: net.name,
      network_passphrase: net.passphrase,
      rpc_url: net.rpcUrl,
      key_source: keys.source,
      accounts: Object.fromEntries(ROLES.map((r) => [r, keys.publicKey(r)])),
      native_sac: nativeSac(net),
    },
  );
  return {
    root,
    net,
    keys,
    wasm,
    file,
    horizon: process.env.HORIZON_PUBNET_URL ?? DEFAULT_HORIZON.pubnet,
    log,
  };
}

/** A committed BEA document. */
export const pdf = (d: Demo, name: string) =>
  new Uint8Array(readFileSync(join(d.root, "fixtures/bea", name)));

/** A market, note, swap or offer of cover by the name that it was opened under. */
export function named<T extends { name: string }>(records: readonly T[], name: string): T {
  const found = records.find((r) => r.name === name);
  if (!found) throw new Error(`the demo has opened nothing named ${name}`);
  return found;
}

export function section(n: string, title: string): void {
  console.log(`\n${n}. ${title}`);
}

/**
 * Records one line of the story. The README's tables and the site's list of steps are made from
 * these.
 */
export function step(
  d: Demo,
  n: string,
  what: string,
  outcome: string,
  tx?: TxRecord | string,
): void {
  const hash = typeof tx === "string" ? tx : tx?.hash;
  const explorer = typeof tx === "string" ? d.net.explorerTx(tx) : tx?.explorer;
  (d.file.data.demo_steps ??= []).push({
    step: n,
    what,
    outcome,
    ...(hash ? { tx: hash } : {}),
    ...(explorer ? { explorer } : {}),
  });
  d.file.save();
  const link = explorer ?? hash;
  d.log(`${what}: ${outcome}${link ? `  ${link}` : ""}`);
}

export async function waitUntil(d: Demo, unix: number, why: string): Promise<void> {
  const ms = unix * 1000 - Date.now();
  if (ms <= 0) return;
  d.log(`waiting ${Math.ceil(ms / 1000)} s ${why}`);
  await new Promise((r) => setTimeout(r, ms + 1500));
}

/** Expects a contract to reject a call in simulation, and returns the error's name. */
export async function rejected(what: string, call: Promise<unknown>): Promise<string> {
  try {
    await read(what, call as never);
  } catch (e) {
    if (e instanceof ContractCallError) return e.contractError;
    throw e;
  }
  throw new Error(`${what} was accepted; the demo expected the contract to reject it`);
}

/**
 * Sends a call that the contract has to refuse and records the failed transaction. `like` reads the
 * same entries.
 */
export async function refused(
  d: Demo,
  label: string,
  role: string,
  call: Promise<unknown>,
  like: Promise<unknown>,
) {
  const tx = await sendRefused(d.net, label, d.keys.keypair(role), call as never, like as never);
  d.file.record(tx);
  return { tx, outcome: `rejected by the contract: ${tx.refused}` };
}
