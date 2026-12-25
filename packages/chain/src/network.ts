import { DEFAULT_HORIZON, DEFAULT_RPC, EXPLORER, NETWORK_PASSPHRASES } from "@first-print/core";

export type WriteNetworkName = "testnet" | "local";

/** The network contracts are deployed to (SPEC §4: WRITE_NETWORK, never mainnet). */
export interface Net {
  name: WriteNetworkName;
  passphrase: string;
  rpcUrl: string;
  horizonUrl: string;
  friendbotUrl: string;
  allowHttp: boolean;
  explorerTx(hash: string): string | undefined;
  explorerContract(id: string): string | undefined;
}

/** The network that `env` names. The page passes its own, and Node's programs use theirs. */
// eslint-disable-next-line no-restricted-globals -- read only where the caller passes nothing
export function writeNetwork(env: NodeJS.ProcessEnv = process.env): Net {
  const name = env.WRITE_NETWORK ?? "testnet";
  if (name === "testnet") {
    return {
      name,
      passphrase: NETWORK_PASSPHRASES.testnet,
      rpcUrl: env.RPC_TESTNET_URL ?? DEFAULT_RPC.testnet,
      horizonUrl: env.HORIZON_TESTNET_URL ?? DEFAULT_HORIZON.testnet,
      friendbotUrl: env.FRIENDBOT_TESTNET_URL ?? "https://friendbot.stellar.org",
      allowHttp: false,
      explorerTx: EXPLORER.testnetTx,
      explorerContract: EXPLORER.testnetContract,
    };
  }
  if (name === "local") {
    return {
      name,
      passphrase: NETWORK_PASSPHRASES.local,
      rpcUrl: env.RPC_LOCAL_URL ?? DEFAULT_RPC.local,
      horizonUrl: env.HORIZON_LOCAL_URL ?? DEFAULT_HORIZON.local,
      friendbotUrl: env.FRIENDBOT_LOCAL_URL ?? "http://localhost:8000/friendbot",
      allowHttp: true,
      explorerTx: () => undefined,
      explorerContract: () => undefined,
    };
  }
  throw new Error(`WRITE_NETWORK must be testnet or local, got ${JSON.stringify(name)}`);
}
