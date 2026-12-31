/**
 * Puts a witness (contracts/witness) beside the oracle of each deployment file:
 *
 *   pnpm deploy:witness <commit> deployments/testnet-live.json …
 *
 * The commit is the one whose witness.yml the contract believes from then on. Nobody has any power
 * over a witness, so an account made for the occasion deploys it, and no key of ours is needed.
 */
import {
  DeploymentFile,
  deployWitness,
  fund,
  loadBuiltWasm,
  writeNetwork,
} from "@first-print/chain";
import { repoRoot } from "@first-print/watcher";
import { Keypair } from "@stellar/stellar-sdk";
import { witnessSpec } from "./witness-spec";

const [commit, ...paths] = process.argv.slice(2);
if (!commit || paths.length === 0)
  throw new Error("usage: pnpm deploy:witness <commit> <deployment file> …");
const spec = await witnessSpec(commit);
const net = writeNetwork();
const kp = Keypair.random();
await fund(net, kp.publicKey());
const { witness: wasm } = loadBuiltWasm(repoRoot());
for (const path of paths)
  await deployWitness({
    net,
    kp,
    file: DeploymentFile.load(path),
    wasm,
    spec,
    log: (line) => console.log(`${path}: ${line}`),
  });
