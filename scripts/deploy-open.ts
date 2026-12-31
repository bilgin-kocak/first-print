/**
 * Puts an oracle on testnet that everybody can sign for, with a witness beside it:
 *
 *   pnpm deploy:open <commit>
 *
 * It has the code of the live one, but the keys of its three attestors are published. So anybody can
 * put a false figure on it, as a thief of the live oracle's keys could, and see which contracts pay
 * on that. Paris's real figures are on it too. The commit is the one whose witness.yml the witness
 * believes. Each run makes a new oracle and writes deployments/testnet-open.json anew.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  DeploymentFile,
  Keys,
  OPEN_PARAMS,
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

const [commit] = process.argv.slice(2);
if (!commit) throw new Error("usage: pnpm deploy:open <commit>");
const root = repoRoot();
const net = writeNetwork();
const keys = Keys.published();
const wasm = loadBuiltWasm(root);
const spec = await witnessSpec(commit);
const log = (line: string) => console.log(line);

const accounts = await fundAccounts(net, keys, ["admin"], log);
const file = DeploymentFile.create(join(root, `deployments/${net.name}-open.json`), {
  kind: "open",
  network: net.name,
  network_passphrase: net.passphrase,
  rpc_url: net.rpcUrl,
  key_source: keys.source,
  accounts,
});
const kp = keys.keypair("admin");
await deployOracle({ net, keys, file, wasm: wasm.oracle, params: OPEN_PARAMS, log });
await registerSeries({ net, admin: kp, file, series: [SERIES.PAR_HIGH_TEMP_C], log });
for (const { file: name, url, ...which } of loadParisIndex(root).entries)
  await proposeParisHigh(
    { file, net, keys, horizon: DEFAULT_HORIZON.pubnet, root, log },
    which,
    readFileSync(join(root, "fixtures/paris", name)),
    url,
  );
await deployWitness({ net, kp, file, wasm: wasm.witness, spec, log });
