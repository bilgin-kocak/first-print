import { DEFAULT_HORIZON, EXPLORER } from "@first-print/core";
import type { Deployment } from "./data";

export const REPO_URL = "https://github.com/bilgin-kocak/first-print";

/** The author's other project. Its contract asks the live oracle before it pays for a figure. */
export const FERMATA = {
  url: "https://github.com/bilgin-kocak/fermata-stellar",
  /** From its deployments/figure-testnet.json: the right answer, and the outdated one. */
  paid: "d3316a6c42367df10419456e07d0d65244cf0dc4870ad89fa9009fcdc7cb1d3e",
  refunded: "c0c6781dc1e83f79cd5a1de94cd6b3d0e1a1842bf1b988738e8c5f95f4a2c3f5",
};

/** The 90-second demo. README.md and docs/DEMO.md link to it too. */
export const VIDEO_ID = "Be2tVrXFwQE";
export const VIDEO_URL = `https://youtu.be/${VIDEO_ID}`;

/** Circle's own USDC on testnet. It's worth nothing, and Stellar's exchange there sells it. */
export const TEST_USDC = {
  code: "USDC",
  issuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
};

export const HORIZON_URL = (import.meta.env.VITE_HORIZON_URL ?? DEFAULT_HORIZON.pubnet).replace(
  /\/$/,
  "",
);

export function rpcUrl(d: Deployment): string {
  return import.meta.env.VITE_RPC_URL ?? d.rpc_url;
}

/** Explorer links for the oracle's network; a local network has none. */
export function explorer(d: Deployment | undefined) {
  const testnet = d?.network === "testnet";
  return {
    tx: (hash: string) => (testnet ? EXPLORER.testnetTx(hash) : undefined),
    contract: (id: string) => (testnet ? EXPLORER.testnetContract(id) : undefined),
    account: (id: string) =>
      testnet ? `https://stellar.expert/explorer/testnet/account/${id}` : undefined,
  };
}

/** Commerce postings are on mainnet. */
export const commerceTx = (hash: string) => EXPLORER.pubnetTx(hash);
export const commerceAccount = (id: string) => EXPLORER.pubnetAccount(id);
