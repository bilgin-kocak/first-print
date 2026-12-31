/** What every `pnpm live` command works with: the network, the keys and the deployment file. */
import { resolve } from "node:path";
import { SERIES, STATIONS } from "@first-print/core";
import {
  ACCOUNT_ROLES,
  DeploymentFile,
  Keys,
  nativeSac,
  registerSeries,
  writeNetwork,
} from "@first-print/chain";
import { PdfMatcher, postingsReader, repoRoot, type OpsContext } from "@first-print/watcher";
import { WEATHER_PATH } from "../docs/format";
import { download } from "../download";
import type { Documents } from "../record-release";
import { weatherFile } from "../weather";

export const root = repoRoot();

/** The options that every command takes. */
export interface Opts {
  deployment: string;
  allowFileKeys?: boolean;
  horizon: string;
}

export const log = (msg: string) => console.log(`[${new Date().toISOString()}] ${msg}`);

/**
 * What every command works with. Refuses a deployment file that belongs to another network or to
 * other keys.
 */
export function open(o: Opts, create = false): OpsContext & { root: string } {
  const net = writeNetwork();
  const keys = Keys.fromEnv({ requireMaster: !o.allowFileKeys, root });
  const path = resolve(root, o.deployment);
  const rest = { net, keys, horizon: o.horizon, root, log };
  if (DeploymentFile.exists(path)) {
    const file = DeploymentFile.load(path);
    if (file.data.network_passphrase !== net.passphrase)
      throw new Error(`${path} belongs to another network`);
    if (file.data.key_source !== keys.source)
      throw new Error(`${path} used ${file.data.key_source} keys, this run has ${keys.source}`);
    if (file.data.accounts.admin !== keys.publicKey("admin"))
      throw new Error(`${path} has another admin; wrong key source`);
    return { ...rest, file };
  }
  if (!create) throw new Error(`${path} does not exist; run accounts or deploy first`);
  const accounts = Object.fromEntries(ACCOUNT_ROLES.map((r) => [r, keys.publicKey(r)]));
  const file = DeploymentFile.create(path, {
    kind: o.allowFileKeys ? "rehearsal" : "live",
    network: net.name,
    network_passphrase: net.passphrase,
    rpc_url: net.rpcUrl,
    key_source: keys.source,
    accounts,
    native_sac: nativeSac(net),
  });
  log(`created ${path}`);
  return { ...rest, file };
}

/** The live contracts, with the weather's own deployment file. */
export function openWeather(o: Opts, path: string): OpsContext {
  const live = open(o);
  return { ...live, file: weatherFile(resolve(root, path), live.file) };
}

/** The file that has the records of `series`. */
export const openFor = (o: Opts, series: string): OpsContext =>
  Object.values(STATIONS).some((s) => s.series === series) ? openWeather(o, WEATHER_PATH) : open(o);

/** Has the admin add a series to the oracle, unless it is there. */
export const register = (ctx: OpsContext, series: (typeof SERIES)[keyof typeof SERIES]) =>
  registerSeries({ ...ctx, admin: ctx.keys.keypair("admin"), series: [series] });

/** Where the documents that a run attests are kept. */
export const CAPTURED = resolve(root, process.env.FP_CAPTURE_DIR ?? "ops/live/captured");

/** Where the official documents come from, for figures that the repository doesn't have yet. */
export function documents(o: Opts): Documents {
  const matcher = new PdfMatcher();
  return {
    postings: (since) => postingsReader(o.horizon, since, log)(),
    match: (memo, extraUrls) => matcher.match(memo, extraUrls),
    download,
    captured: CAPTURED,
  };
}
