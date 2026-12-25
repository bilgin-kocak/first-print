/**
 * Runs of ours for the fake chain (@first-print/chain/testing). Like a new job
 * on GitHub, each one knows what the deployment file on disk says, and nothing
 * else.
 */
import {
  ACCOUNT_ROLES,
  DeploymentFile,
  Keys,
  writeNetwork,
  type Deployment,
} from "@first-print/chain";
import { repoRoot, type OpsContext } from "../src/index";
import { HORIZON } from "./fake-horizon";

/** Keys that only tests use. */
export const keys = Keys.fromEnv({ requireMaster: true }, { FP_MASTER_SEED: "01".repeat(32) });

/** The contracts of the fake chain, in a deployment file that has nothing else yet. */
function create(path: string): DeploymentFile {
  return DeploymentFile.create(path, {
    kind: "rehearsal",
    network: "testnet",
    network_passphrase: "test",
    rpc_url: "https://rpc.test",
    key_source: "master-seed",
    accounts: Object.fromEntries(ACCOUNT_ROLES.map((r) => [r, keys.publicKey(r)])),
    contracts: {
      oracle: {
        id: "C".padEnd(56, "A"),
        deploy_tx: "o",
        challenge_window: 3600,
        bond_amount: "0",
        as_of_grace: 0,
      },
      market: { id: "CMARKET", deploy_tx: "m" },
    },
  });
}

/** A run on the deployment file at `path`. `fill` adds to a file that isn't there yet. */
export function runOn(
  path: string,
  log: OpsContext["log"],
  fill: (d: Deployment) => void = () => {},
): OpsContext & { root: string } {
  if (!DeploymentFile.exists(path)) {
    const file = create(path);
    fill(file.data);
    file.save();
  }
  return {
    file: DeploymentFile.load(path),
    net: writeNetwork({ WRITE_NETWORK: "testnet" }),
    keys,
    horizon: HORIZON,
    root: repoRoot(),
    log,
  };
}
