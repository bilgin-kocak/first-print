/**
 * Steps that a rerun must not make twice. Code and contracts are looked up in the deployment file. A
 * transaction can also go through although its answer gets lost, so what a contract of ours numbers
 * (markets, offers of cover, aid) is looked up on chain as well. A contract isn't, nor is a note or
 * a swap (notes.ts, swaps.ts): a rerun makes a second one, and the file knows only that.
 */
import { bytesToHex, sha256 } from "@first-print/core";
import type { Keypair, contract } from "@stellar/stellar-sdk";
import type { DeploymentFile } from "./deployments";
import { eventTx } from "./events";
import type { Keys } from "./keys";
import type { Net } from "./network";
import type { Contracts } from "./records";
import { ContractCallError, clientOptions, deployContract, uploadWasm, type TxRecord } from "./tx";

export type Log = (msg: string) => void;

/** What a step needs: a network, our keys, and the file that it writes its result into. */
export interface Context {
  net: Net;
  keys: Keys;
  file: DeploymentFile;
  log: Log;
}

/** The hash of a contract's code. Throws if the file's contract of that name has another one. */
export function sameBuild(file: DeploymentFile, name: string, code: Uint8Array): string {
  const hash = bytesToHex(sha256(code));
  const known = file.data.wasm?.[name];
  if (known && known.sha256 !== hash)
    throw new Error(
      `${file.path} was deployed from ${name} wasm ${known.sha256}, but the build is ${hash}; refusing to mix`,
    );
  return hash;
}

/** Uploads a contract's code unless the deployment file already has it; returns its hash. */
export async function uploadOnce(opts: {
  net: Net;
  kp: Keypair;
  file: DeploymentFile;
  name: string;
  code: Uint8Array;
  log: Log;
}): Promise<string> {
  const { net, kp, file, name, code, log } = opts;
  const wasm = (file.data.wasm ??= {});
  const hash = sameBuild(file, name, code);
  if (wasm[name]) {
    log(`${name} wasm ${hash}: already uploaded`);
    return hash;
  }
  const { wasmHash, record } = await uploadWasm(net, kp, code, `upload ${name} wasm`);
  wasm[name] = { sha256: wasmHash, upload_tx: record.hash };
  file.record(record);
  log(`${name} wasm ${wasmHash}: uploaded in ${record.hash}`);
  return wasmHash;
}

/** What a client's `deploy` needs besides the contract's own arguments. */
export type DeployOptions = ReturnType<typeof clientOptions> & { wasmHash: string; format: "hex" };
type Known<K extends keyof Contracts> = NonNullable<Contracts[K]>;

/** Deploys one of our contracts, code and all, unless the deployment file has it. */
export async function deployOnce<K extends keyof Contracts>(opts: {
  net: Net;
  kp: Keypair;
  file: DeploymentFile;
  name: K;
  wasm: Uint8Array;
  /** The `deploy` of the contract's client, with the contract's own arguments. */
  deploy: (options: DeployOptions) => Promise<contract.AssembledTransaction<contract.Client>>;
  /** What the file keeps besides the address and the transaction. */
  also: Omit<Known<K>, "id" | "deploy_tx">;
  /** Whether the one that the file has will do. */
  fits?: (known: Known<K>) => boolean;
  log: Log;
}): Promise<Known<K>> {
  const { net, kp, file, name, fits = () => true, log } = opts;
  const contracts = file.require("contracts");
  const known = contracts[name] as Known<K> | undefined;
  if (known && fits(known)) {
    log(`${name} contract ${known.id}: already deployed`);
    return known;
  }
  const wasmHash = await uploadOnce({ net, kp, file, name, code: opts.wasm, log });
  const options: DeployOptions = { ...clientOptions(net, kp), wasmHash, format: "hex" };
  const { id, record } = await deployContract(net, `deploy ${name}`, opts.deploy(options));
  const made = { id, deploy_tx: record.hash, ...opts.also } as Known<K>;
  contracts[name] = made;
  file.record(record);
  log(`${name} contract ${id}: deployed in ${record.hash}`);
  return made;
}

/** The transaction of an earlier run whose answer got lost, by the event it left. */
export async function sentEarlier(
  net: Net,
  contractId: string,
  topics: string[],
  label: string,
): Promise<TxRecord> {
  const tx = await eventTx(net, contractId, topics, label);
  if (!tx)
    throw new Error(
      `${label}: it's on chain already, but the network has forgotten the transaction`,
    );
  return tx;
}

/**
 * Opens something that its contract numbers, unless an earlier run of ours did without hearing back.
 * That one can only come after those in our file.
 */
export async function openOnce<T>(opts: {
  net: Net;
  contractId: string;
  label: string;
  /** Those in our file. */
  known: ReadonlyArray<{ id: number }>;
  ask: (id: bigint) => Promise<T>;
  /** How the contract refuses to answer past the last one. */
  unknown: string;
  isOurs: (item: T) => boolean;
  /** The event that the contract left when it opened this one. */
  event: (id: bigint) => string[];
  open: () => Promise<{ record: TxRecord; result: bigint }>;
}): Promise<{ id: bigint; record: TxRecord; earlier?: T }> {
  const { net, contractId, label } = opts;
  for (let id = BigInt(1 + Math.max(-1, ...opts.known.map((x) => x.id))); ; id++) {
    let item: T;
    try {
      item = await opts.ask(id);
    } catch (e) {
      if (!(e instanceof ContractCallError && e.contractError === opts.unknown)) throw e;
      const { record, result } = await opts.open();
      return { id: result, record };
    }
    if (opts.isOurs(item)) {
      const record = await sentEarlier(net, contractId, opts.event(id), label);
      return { id, record, earlier: item };
    }
  }
}
