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
import { GITHUB_KEYS_URL, signingKeys, type KeyList } from "@first-print/core";
import { fetchJson, repoRoot } from "@first-print/watcher";
import { Keypair } from "@stellar/stellar-sdk";

/** GitHub's number of the account that this repository belongs to. */
const OWNER = 30844607n;

const [commit, ...paths] = process.argv.slice(2);
if (!/^[0-9a-f]{40}$/.test(commit ?? "") || paths.length === 0)
  throw new Error("usage: pnpm deploy:witness <commit> <deployment file> …");
const net = writeNetwork();
const kp = Keypair.random();
await fund(net, kp.publicKey());
const keys = [...signingKeys(await fetchJson<KeyList>(GITHUB_KEYS_URL)).values()];
const { witness: wasm } = loadBuiltWasm(repoRoot());
for (const path of paths)
  await deployWitness({
    net,
    kp,
    file: DeploymentFile.load(path),
    wasm,
    spec: {
      workflow: `bilgin-kocak/first-print/.github/workflows/witness.yml@${commit}`,
      owner: OWNER,
      keys,
    },
    log: (line) => console.log(`${path}: ${line}`),
  });
