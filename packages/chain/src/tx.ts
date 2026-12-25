import { Asset, Contract, Operation, TransactionBuilder, contract, xdr, type Keypair } from "@stellar/stellar-sdk";
import { bytesToHex, sha256 } from "@first-print/core";
import type { Net } from "./network";
import { rpcServer } from "./rpc";

export { rpcServer };

export interface TxRecord {
  label: string;
  hash: string;
  ledger?: number;
  at: string;
  explorer?: string;
}

/**
 * The most a transaction offers for its place in a ledger, in stroops. The
 * network charges its minimum, 100, unless more transactions compete than fit.
 */
const INCLUSION_FEE = "10000";

/** The native asset's Stellar Asset Contract id on `net`. */
export function nativeSac(net: Net): string {
  return Asset.native().contractId(net.passphrase);
}

export interface FundOptions {
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  /** Tries in all, for answers that may pass: 5xx, 429 or no answer. */
  attempts?: number;
  delayMs?: number;
}

/**
 * Creates and funds the account with friendbot; an existing account is left
 * alone. Friendbot answers 502 for a while after a local network reports
 * healthy, and testnet's rate-limits now and then, so those are retried.
 */
export async function fund(net: Net, publicKey: string, o: FundOptions = {}): Promise<"funded" | "exists"> {
  try {
    await rpcServer(net, { sleep: o.sleep }).getAccount(publicKey);
    return "exists";
  } catch {
    // not found: ask friendbot
  }
  const get = o.fetch ?? fetch;
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const attempts = o.attempts ?? 6;
  for (let i = 1; ; i++) {
    let status = 0;
    let body: string;
    try {
      const res = await get(`${net.friendbotUrl}?addr=${encodeURIComponent(publicKey)}`);
      if (res.ok) return "funded";
      status = res.status;
      body = await res.text();
    } catch (e) {
      body = (e as Error).message;
    }
    if (body.includes("createAccountAlreadyExist")) return "exists";
    const transient = status === 0 || status === 429 || status >= 500;
    if (!transient || i >= attempts) {
      throw new Error(`friendbot ${status || "unreachable"} for ${publicKey} (try ${i} of ${attempts}): ${body.slice(0, 300)}`);
    }
    await sleep((o.delayMs ?? 5_000) * i);
  }
}

export function clientOptions(net: Net, kp?: Keypair) {
  return {
    networkPassphrase: net.passphrase,
    rpcUrl: net.rpcUrl,
    allowHttp: net.allowHttp,
    server: rpcServer(net),
    fee: INCLUSION_FEE,
    ...(kp ? { publicKey: kp.publicKey(), ...contract.basicNodeSigner(kp, net.passphrase) } : {}),
  };
}

type ErrorNames = Record<number, { message: string }>;
const errorNames = new Map<string, ErrorNames>();

/**
 * Contract error names by contract id. The SDK labels error codes with their
 * doc comments, which ours do not have, so calls are decoded here instead.
 */
export function registerErrorNames(contractId: string, names: ErrorNames): void {
  errorNames.set(contractId, names);
}

function errorName(contractId: string, code: number): string {
  return errorNames.get(contractId)?.[code]?.message ?? `contract error #${code}`;
}

/** The contract error a simulation returned, if any. */
function simulatedError(t: contract.AssembledTransaction<unknown>): string | undefined {
  let retval: xdr.ScVal;
  try {
    retval = t.simulationData.result.retval;
  } catch (e) {
    const code = /Error\(Contract, #(\d+)\)/.exec(String(e))?.[1];
    if (code) return errorName(t.options.contractId, Number(code));
    throw e;
  }
  if (retval.type !== "scvError") return undefined;
  const err = retval.value;
  if (err.type !== "sceContract") return `host error ${err.type}`;
  return errorName(t.options.contractId, err.contractCode);
}

interface ResultLike {
  isErr(): boolean;
  unwrap(): unknown;
}

function isResult(v: unknown): v is ResultLike {
  return typeof v === "object" && v !== null && typeof (v as ResultLike).isErr === "function";
}

export class ContractCallError extends Error {
  constructor(
    readonly what: string,
    readonly contractError: string,
  ) {
    super(`${what}: ${contractError}`);
  }
}

/** The transaction reached the network but didn't succeed there, although its simulation did. */
export class TransactionFailedError extends Error {
  constructor(
    readonly what: string,
    readonly hash: string,
    readonly status: string,
  ) {
    super(`${what}: transaction ${hash} ended ${status}`);
  }
}

function checked<T>(t: contract.AssembledTransaction<T | contract.Result<T>>, what: string): T {
  const failure = simulatedError(t as contract.AssembledTransaction<unknown>);
  if (failure) throw new ContractCallError(what, failure);
  const value = t.result;
  if (isResult(value)) {
    if (value.isErr()) throw new ContractCallError(what, "unrecognised contract error");
    return value.unwrap() as T;
  }
  return value as T;
}

/** Simulated read: returns the unwrapped value or throws the contract error's name. */
export async function read<T>(what: string, tx: Promise<contract.AssembledTransaction<T | contract.Result<T>>>): Promise<T> {
  return checked(await tx, what);
}

/**
 * Signs and submits an assembled call; fails on a simulated contract error
 * before sending. `cosigners` are the accounts besides the sender whose
 * authorization the call needs.
 */
export async function send<T>(
  net: Net,
  label: string,
  tx: Promise<contract.AssembledTransaction<T>>,
  cosigners: readonly Keypair[] = [],
): Promise<{ record: TxRecord; result: T }> {
  const t = await tx;
  checked(t as contract.AssembledTransaction<unknown>, label);
  for (const kp of cosigners) {
    await t.signAuthEntries({ address: kp.publicKey(), signAuthEntry: contract.basicNodeSigner(kp, net.passphrase).signAuthEntry });
  }
  const sent = await t.signAndSend();
  const hash = sent.sendTransactionResponse?.hash;
  if (!hash) throw new Error(`${label}: no transaction hash returned`);
  const got = sent.getTransactionResponse;
  if (got && got.status !== "SUCCESS") throw new TransactionFailedError(label, hash, got.status);
  const ledger = got && "ledger" in got ? (got.ledger as number) : undefined;
  return {
    record: { label, hash, ledger, at: new Date().toISOString(), explorer: net.explorerTx(hash) },
    result: sent.result,
  };
}

/** Uploads contract code; returns its sha256 (the wasm hash) and the transaction. */
export async function uploadWasm(
  net: Net,
  kp: Keypair,
  wasm: Uint8Array,
  label: string,
): Promise<{ wasmHash: string; record: TxRecord }> {
  const record = await submitOperation(net, kp, Operation.uploadContractWasm({ wasm: Buffer.from(wasm) }), label);
  return { wasmHash: bytesToHex(sha256(wasm)), record };
}

/**
 * Deploys the native asset's contract when the network doesn't have it yet.
 * Testnet and mainnet already do; a fresh local network does not.
 */
export async function ensureNativeSac(net: Net, kp: Keypair): Promise<{ id: string; record?: TxRecord }> {
  const id = nativeSac(net);
  const { entries } = await rpcServer(net).getLedgerEntries(new Contract(id).getFootprint());
  if (entries.length > 0) return { id };
  const op = Operation.createStellarAssetContract({ asset: Asset.native() });
  const record = await submitOperation(net, kp, op, "deploy the native XLM asset contract");
  return { id, record };
}

/** Prepares, signs, sends and waits for a one-operation transaction that isn't a contract-client call. */
async function submitOperation(net: Net, kp: Keypair, op: xdr.Operation, label: string): Promise<TxRecord> {
  const server = rpcServer(net);
  const account = await server.getAccount(kp.publicKey());
  const tx = new TransactionBuilder(account, { fee: INCLUSION_FEE, networkPassphrase: net.passphrase })
    .addOperation(op)
    .setTimeout(120)
    .build();
  const prepared = await server.prepareTransaction(tx);
  prepared.sign(kp);
  const res = await server.sendTransaction(prepared);
  if (res.status === "ERROR") throw new Error(`${label}: send failed ${JSON.stringify(res.errorResult)}`);
  const final = await server.pollTransaction(res.hash, { attempts: 30 });
  if (final.status !== "SUCCESS") throw new Error(`${label}: transaction ${res.hash} ended ${final.status}`);
  return { label, hash: res.hash, ledger: final.ledger, at: new Date().toISOString(), explorer: net.explorerTx(res.hash) };
}
