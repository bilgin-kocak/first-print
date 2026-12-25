import type { Deployment } from "../src/data";

type Parts = Partial<Omit<Deployment, "contracts">> & { contracts?: Partial<Deployment["contracts"]> };

/** A demo deployment with an oracle and nothing on it, except for what a test puts there. */
export function deploymentOf({ contracts, ...parts }: Parts = {}): Deployment {
  return {
    file: "testnet.json",
    kind: "demo",
    network: "testnet",
    network_passphrase: "Test SDF Network ; September 2015",
    rpc_url: "https://rpc.test",
    created_at: "2026-12-24T14:51:00Z",
    updated_at: "2026-12-24T14:57:00Z",
    accounts: {},
    contracts: { oracle: { id: "CORACLE", deploy_tx: "d1", challenge_window: 30, bond_amount: "100000000", as_of_grace: 172800 }, ...contracts },
    vintages: [],
    markets: [],
    ...parts,
  };
}
