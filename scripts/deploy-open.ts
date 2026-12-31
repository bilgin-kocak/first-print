/**
 * Puts an oracle on testnet that everybody can sign for, with a witness and an aid contract beside
 * it:
 *
 *   pnpm deploy:open <commit> [--new]
 *
 * It has the code of the live one, but the keys of its three attestors are published. So anybody can
 * put a false figure on it, as a thief of the live oracle's keys could, and see which contracts pay
 * on that. Paris's real figures are on it too. The commit is the one whose witness.yml the witness
 * believes. A run adds what deployments/testnet-open.json doesn't have yet, and with `--new` it
 * starts over with an oracle of its own.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  DeploymentFile,
  Keys,
  OPEN_PARAMS,
  deployAid,
  deployOracle,
  deployWitness,
  fundAccounts,
  loadBuiltWasm,
  registerSeries,
  writeNetwork,
} from "@first-print/chain";
import { DEFAULT_HORIZON, SERIES } from "@first-print/core";
import { proposeParisHigh, repoRoot } from "@first-print/watcher";
import { loadParisIndex } from "./paris-fixtures";
import { witnessSpec } from "./witness-spec";

const [commit, anew] = process.argv.slice(2);
if (!commit) throw new Error("usage: pnpm deploy:open <commit> [--new]");
const root = repoRoot();
const net = writeNetwork();
const keys = Keys.published();
const wasm = loadBuiltWasm(root);
const spec = await witnessSpec(commit);
const log = (line: string) => console.log(line);

const accounts = await fundAccounts(net, keys, ["admin"], log);
const path = join(root, `deployments/${net.name}-open.json`);
const file =
  DeploymentFile.exists(path) && anew !== "--new"
    ? DeploymentFile.load(path)
    : DeploymentFile.create(path, {
        kind: "open",
        network: net.name,
        network_passphrase: net.passphrase,
        rpc_url: net.rpcUrl,
        key_source: keys.source,
        accounts,
      });
const { contracts, series } = file.data;
/** The admin's key is another one in every run, and only the first can register a series. */
const orphan = contracts?.oracle !== undefined && !series?.length;
const ctx = { net, keys, file, log };
await deployOracle({ ...ctx, wasm: wasm.oracle, params: OPEN_PARAMS });
await registerSeries({
  ...ctx,
  admin: keys.keypair("admin"),
  series: [SERIES.PAR_HIGH_TEMP_C],
}).catch((e: unknown) => {
  if (!orphan) throw e;
  const why = "the run that deployed this oracle stopped before it registered the series";
  throw new Error(`${why}, and its admin's key is gone. Start over with --new.`, { cause: e });
});
for (const { file: name, url, ...which } of loadParisIndex(root).entries)
  await proposeParisHigh(
    { ...ctx, horizon: DEFAULT_HORIZON.pubnet, root },
    which,
    readFileSync(join(root, "fixtures/paris", name)),
    url,
  );
await deployWitness({ ...ctx, kp: keys.keypair("admin"), wasm: wasm.witness, spec });
// For the one of the two contracts on the page that asks this oracle itself.
await deployAid({ ...ctx, wasm: wasm.aid });
