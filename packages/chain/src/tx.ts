import {
  Address,
  Asset,
  Contract,
  Operation,
  SorobanDataBuilder,
  TransactionBuilder,
  contract,
  rpc,
  xdr,
  type Keypair,
  type Transaction,
} from "@stellar/stellar-sdk";
import { bytesToHex, sha256 } from "@first-print/core";
import type { Net } from "./network";
import { landed, ledgerTime, rpcServer } from "./rpc";

export { ledgerTime, rpcServer };

export interface TxRecord {
  label: string;
  hash: string;
  ledger?: number;
  at: string;
  explorer?: string;
  /** Set on a transaction that failed as intended: why the contract refused the call. */
  refused?: string;
}

/**
 * The most a transaction offers for its place in a ledger, in stroops: 1 XLM. The network charges
 * its minimum, 100, unless more transactions compete than fit. Then it turns lower offers away: on
 * Dec 31, 2026 one of 10,000, when testnet asked for 54,112.
 */
const INCLUSION_FEE = "10000000";

/**
 * How long a transaction may still get into a ledger, in seconds. We wait for it as long. The
 * sender's clock sets the limit, so this leaves room for one that is a few minutes slow.
 */
const VALID_S = 300;

/** The native asset's Stellar Asset Contract id on `net`. */
export function nativeSac(net: Net): string {
  return Asset.native().contractId(net.passphrase);
}

/** Friendbot didn't fund an account, so nothing else was tried with it. */
export class FriendbotError extends Error {}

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
export async function fund(
  net: Net,
  publicKey: string,
  o: FundOptions = {},
): Promise<"funded" | "exists"> {
  try {
    await rpcServer(net, { sleep: o.sleep }).getAccount(publicKey);
    return "exists";
  } catch {
    // Not there, or the node didn't say. Friendbot knows either way.
  }
  const get = o.fetch ?? fetch;
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const attempts = o.attempts ?? 6;
  for (let i = 1; ; i++) {
    let status = 0;
    let body: string;
    try {
      const res = await get(`${net.friendbotUrl}?addr=${encodeURIComponent(publicKey)}`, {
        signal: AbortSignal.timeout(30_000),
      });
      if (res.ok) {
        const { hash } = (await res.json()) as { hash?: string };
        if (hash) await landed(net, hash, sleep);
        return "funded";
      }
      status = res.status;
      body = await res.text();
    } catch (e) {
      body = (e as Error).message;
    }
    if (body.includes("createAccountAlreadyExist")) return "exists";
    const transient = status === 0 || status === 429 || status >= 500;
    if (!transient || i >= attempts) {
      throw new FriendbotError(
        `friendbot ${status || "unreachable"} for ${publicKey} (try ${i} of ${attempts}): ${body.slice(0, 300)}`,
      );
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
    timeoutInSeconds: VALID_S,
    ...(kp ? { publicKey: kp.publicKey(), ...contract.basicNodeSigner(kp, net.passphrase) } : {}),
  };
}

export type ErrorNames = Record<number, { message: string }>;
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

/** The error that an event of the host reports: `error` while a call runs, `host_fn_failed` after. */
function reported(
  { event }: xdr.DiagnosticEvent,
  as: "error" | "host_fn_failed",
): xdr.ScError | undefined {
  const [what, why] = event.body.v0.topics;
  const named = what?.type === "scvSymbol" && what.value.toString() === as;
  return named && why?.type === "scvError" ? why.value : undefined;
}

/**
 * The name of the error code that a simulated call was refused with. The code can come from a
 * contract that ours called: a token refuses a transfer that way when a balance is too low. The
 * first contract that reports the code is the one it belongs to.
 */
function refusal(t: contract.AssembledTransaction<unknown>, code: number): string {
  const events = t.simulation && rpc.Api.isSimulationError(t.simulation) ? t.simulation.events : [];
  const id = events.find((e) => {
    const err = reported(e, "error");
    return err?.type === "sceContract" && err.contractCode === code;
  })?.event.contractId;
  return errorName(id ? Address.contract(id.value).toString() : t.options.contractId, code);
}

/**
 * The contract error that stopped a simulated call, if any. It never comes as the call's value: the
 * host fails a call that returns an error.
 */
function simulatedError(t: contract.AssembledTransaction<unknown>): string | undefined {
  try {
    void t.simulationData;
    return undefined;
  } catch (e) {
    const code = /Error\(Contract, #(\d+)\)/.exec(String(e))?.[1];
    if (code) return refusal(t, Number(code));
    throw e;
  }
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

/**
 * A call of a contract function that gives a `T`. The SDK wraps it in a Result when the function
 * can fail.
 */
type Call<T> = Promise<contract.AssembledTransaction<T | contract.Result<T>>>;

const isResult = <T>(value: T | contract.Result<T>): value is contract.Result<T> =>
  typeof value === "object" && value !== null && "unwrap" in value;

/** The function's own value, without the SDK's wrapper. */
const unwrapped = <T>(value: T | contract.Result<T>): T =>
  isResult(value) ? value.unwrap() : value;

/** Simulated read: returns the function's value, or throws the contract error's name. */
export async function read<T>(what: string, call: Call<T>): Promise<T> {
  const t = await call;
  const failure = simulatedError(t);
  if (failure) throw new ContractCallError(what, failure);
  return unwrapped(t.result);
}

/**
 * Asks until the answer shows what our last transaction changed. A node that
 * is a ledger behind still answers from before it.
 */
export async function askUntil<T>(
  ask: () => Promise<T>,
  shows: (answer: T) => boolean,
): Promise<T> {
  for (let i = 1; ; i++) {
    const answer = await ask();
    if (shows(answer)) return answer;
    if (i === 10)
      throw new Error("our transaction went through, but the network still answers from before it");
    await new Promise((r) => setTimeout(r, 2_000));
  }
}

/**
 * Signs and submits an assembled call; fails on a simulated contract error
 * before sending. `cosigners` are the accounts besides the sender whose
 * authorization the call needs.
 */
export async function send<T>(
  net: Net,
  label: string,
  call: Call<T>,
  cosigners: readonly Keypair[] = [],
): Promise<{ record: TxRecord; result: T }> {
  const t = await call;
  await read(label, call);
  for (const kp of cosigners) {
    await t.signAuthEntries({
      address: kp.publicKey(),
      signAuthEntry: contract.basicNodeSigner(kp, net.passphrase).signAuthEntry,
    });
  }
  // Sent even when it only reads: a read that is sent renews the contract's storage.
  const sent = await t.signAndSend({ force: true });
  const hash = sent.sendTransactionResponse?.hash;
  if (!hash) throw new Error(`${label}: no transaction hash returned`);
  const got = sent.getTransactionResponse;
  if (got && got.status !== rpc.Api.GetTransactionStatus.SUCCESS)
    throw new TransactionFailedError(label, hash, got.status);
  const ledger = got && "ledger" in got ? got.ledger : undefined;
  return {
    record: { label, hash, ledger, at: new Date().toISOString(), explorer: net.explorerTx(hash) },
    result: unwrapped(sent.result),
  };
}

/**
 * Sends a contract's deployment, which the clients' `deploy` functions assemble, and returns the
 * new contract's id.
 */
export async function deployContract(
  net: Net,
  label: string,
  deployment: Promise<contract.AssembledTransaction<contract.Client>>,
): Promise<{ id: string; record: TxRecord }> {
  const { record, result } = await send<contract.Client>(net, label, deployment);
  return { id: result.options.contractId, record };
}

/**
 * How a call failed, as the host writes it: `Error(Contract, #4)`, `Error(Crypto, InvalidInput)`.
 */
const hostError = (text: string) => /Error\(\w+, #?\w+\)/.exec(text)?.[0];

/** The same, from the event that the host adds to a transaction it stopped. */
function failure(events: readonly xdr.DiagnosticEvent[] = []): string | undefined {
  const err = events.map((e) => reported(e, "host_fn_failed")).find(Boolean);
  if (!err) return undefined;
  if (err.type === "sceContract") return `Error(Contract, #${err.contractCode})`;
  return `Error(${err.type.replace(/^sce/, "")}, ${err.code.name.replace(/^scec/, "")})`;
}

/** What a refused call may use. The contracts refuse long before this. */
const REFUSAL = { instructions: 30_000_000, diskReadBytes: 100_000, resourceFee: 3_000_000 };

/**
 * Sends a call that the contract refuses, so that the refusal is a failed
 * transaction which anyone can look up. Simulation gives such a call no
 * footprint, so it borrows those of `like`, reads that need the same entries.
 * Returns only if the network refused it for the reason that the simulation
 * gave.
 */
export async function sendRefused(
  net: Net,
  label: string,
  kp: Keypair,
  call: Promise<contract.AssembledTransaction<unknown>>,
  ...like: ReadonlyArray<Promise<contract.AssembledTransaction<unknown>>>
): Promise<TxRecord & { refused: string }> {
  const [t, ...reads] = await Promise.all([call, ...like]);
  let why: string | undefined;
  try {
    void t.simulationData;
  } catch (e) {
    why = hostError(String(e));
    if (!why) throw e;
  }
  const op = t.built?.operations[0];
  if (
    !why ||
    op?.type !== "invokeHostFunction" ||
    op.func.type !== "hostFunctionTypeInvokeContract"
  ) {
    throw new Error(`${label}: the contract would accept this call, so it wasn't sent`);
  }
  // The sender stands behind the call, for the functions that ask who is calling.
  const auth = new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({
      function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
        op.func.invokeContract,
      ),
      subInvocations: [],
    }),
  });
  const entries = reads.flatMap((r) => {
    const { readOnly, readWrite } = new SorobanDataBuilder(
      r.simulationData.transactionData,
    ).getFootprint();
    return [...readOnly, ...readWrite];
  });
  const data = new SorobanDataBuilder()
    // Each entry once, also if two reads need it.
    .setReadOnly([...new Map(entries.map((key) => [key.toXDR("base64"), key])).values()])
    .setResources(REFUSAL.instructions, REFUSAL.diskReadBytes, 0)
    .setResourceFee(REFUSAL.resourceFee)
    .build();
  const server = rpcServer(net);
  const fee = String(Number(INCLUSION_FEE) + REFUSAL.resourceFee);
  const tx = new TransactionBuilder(await server.getAccount(kp.publicKey()), {
    fee,
    networkPassphrase: net.passphrase,
  })
    .addOperation(Operation.invokeHostFunction({ func: op.func, auth: [auth] }))
    .setSorobanData(data)
    .setTimeout(VALID_S)
    .build();
  tx.sign(kp);
  const sent = await server.sendTransaction(tx);
  if (sent.status !== "PENDING")
    throw new Error(`${label}: send failed ${JSON.stringify(sent.errorResult ?? sent.status)}`);
  const final = await server.pollTransaction(sent.hash, { attempts: VALID_S });
  if (final.status !== rpc.Api.GetTransactionStatus.FAILED)
    throw new TransactionFailedError(label, sent.hash, final.status);
  const said = failure(final.diagnosticEventsXdr);
  if (said !== why)
    throw new Error(
      `${label}: transaction ${sent.hash} failed with ${said ?? "no reason given"}, the simulation with ${why}`,
    );
  const code = /^Error\(Contract, #(\d+)\)$/.exec(why)?.[1];
  return {
    label,
    hash: sent.hash,
    ledger: final.ledger,
    at: new Date().toISOString(),
    explorer: net.explorerTx(sent.hash),
    refused: code ? refusal(t, Number(code)) : why,
  };
}

/** Uploads contract code; returns its sha256 (the wasm hash) and the transaction. */
export async function uploadWasm(
  net: Net,
  kp: Keypair,
  wasm: Uint8Array,
  label: string,
): Promise<{ wasmHash: string; record: TxRecord }> {
  const record = await submitOperation(net, kp, Operation.uploadContractWasm({ wasm }), label);
  return { wasmHash: bytesToHex(sha256(wasm)), record };
}

/**
 * Deploys the native asset's contract when the network doesn't have it yet.
 * Testnet and mainnet already do; a fresh local network does not.
 */
export async function ensureNativeSac(
  net: Net,
  kp: Keypair,
): Promise<{ id: string; record?: TxRecord }> {
  const id = nativeSac(net);
  const { entries } = await rpcServer(net).getLedgerEntries(new Contract(id).getFootprint());
  if (entries.length > 0) return { id };
  const op = Operation.createStellarAssetContract({ asset: Asset.native() });
  const record = await submitOperation(net, kp, op, "deploy the native XLM asset contract");
  return { id, record };
}

/**
 * Sends operations on accounts and assets in one transaction: all of them go through, or none does.
 * `cosigners` are the accounts besides the sender that an operation acts for. One that an earlier
 * operation creates can be among them.
 */
export async function sendOperations(
  net: Net,
  label: string,
  kp: Keypair,
  operations: readonly xdr.Operation[],
  cosigners: readonly Keypair[] = [],
): Promise<TxRecord> {
  return submit(net, label, await transactionOf(net, kp, operations), [kp, ...cosigners]);
}

/** Sends an operation on contracts that no client makes. */
async function submitOperation(
  net: Net,
  kp: Keypair,
  op: xdr.Operation,
  label: string,
): Promise<TxRecord> {
  const tx = await transactionOf(net, kp, [op]);
  return submit(net, label, await rpcServer(net).prepareTransaction(tx), [kp]);
}

async function transactionOf(
  net: Net,
  kp: Keypair,
  operations: readonly xdr.Operation[],
): Promise<Transaction> {
  const tx = new TransactionBuilder(await rpcServer(net).getAccount(kp.publicKey()), {
    fee: INCLUSION_FEE,
    networkPassphrase: net.passphrase,
  });
  for (const op of operations) tx.addOperation(op);
  return tx.setTimeout(VALID_S).build();
}

/** Signs a transaction, sends it and waits until it's on the ledger. */
async function submit(
  net: Net,
  label: string,
  tx: Transaction,
  signers: readonly Keypair[],
): Promise<TxRecord> {
  const server = rpcServer(net);
  tx.sign(...signers);
  const res = await server.sendTransaction(tx);
  if (res.status !== "PENDING")
    throw new Error(`${label}: send failed ${JSON.stringify(res.errorResult ?? res.status)}`);
  const final = await server.pollTransaction(res.hash, { attempts: VALID_S });
  if (final.status !== rpc.Api.GetTransactionStatus.SUCCESS)
    throw new TransactionFailedError(label, res.hash, final.status);
  return {
    label,
    hash: res.hash,
    ledger: final.ledger,
    at: new Date().toISOString(),
    explorer: net.explorerTx(res.hash),
  };
}
