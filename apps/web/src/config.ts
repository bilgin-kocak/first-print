import { DEFAULT_HORIZON, EXPLORER } from "@first-print/core";
import type { Deployment } from "./data";

export const REPO_URL = "https://github.com/bilgin-kocak/first-print";

/** The 90-second demo. README.md and docs/DEMO.md link to it too. */
export const VIDEO_ID = "Be2tVrXFwQE";
export const VIDEO_URL = `https://youtu.be/${VIDEO_ID}`;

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
