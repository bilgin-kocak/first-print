/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Horizon for Stellar mainnet, where Commerce posts (default https://horizon.stellar.org). */
  readonly VITE_HORIZON_URL?: string;
  /** Soroban RPC for the oracle's network (default: the deployment file's rpc_url). */
  readonly VITE_RPC_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
