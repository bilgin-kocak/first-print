/** Opens and settles a swap on the revision between two estimates (examples/swap). */
import type { Policy } from "@first-print/bindings/oracle";
import type { Terms } from "@first-print/bindings/swap";
import { SERIES } from "@first-print/core";
import { SwapClient, oracleClient, swapClient } from "./clients";
import type { DeploymentFile } from "./deployments";
import type { Keys } from "./keys";
import type { Net } from "./network";
import { readyAnswer } from "./notes";
import { policyText, type SwapRecord } from "./records";
import { uploadOnce, type Log } from "./stack";
import { askUntil, clientOptions, deployContract, nativeSac, read, send } from "./tx";

export interface SwapSpec {
  name: string;
  period: number;
  from: Policy;
  to: Policy;
  /** Account roles. */
  long: string;
  short: string;
  notional: bigint;
  capBps: bigint;
  fallbackAt: bigint;
}

/**
 * Opens a swap on a revision (once), deploying the swap contract first if the file has none. Both
 * sides sign.
 */
export async function openSwap(opts: {
  net: Net;
  keys: Keys;
  file: DeploymentFile;
  wasm: Uint8Array;
  spec: SwapSpec;
  log: Log;
}): Promise<SwapRecord> {
  const { net, keys, file, spec, log } = opts;
  const contracts = file.require("contracts");
  const swaps = (file.data.swaps ??= []);
  const known = swaps.find((s) => s.name === spec.name);
  if (known) {
    log(`swap ${spec.name}: already open as #${known.id}`);
    return known;
  }
  if (!contracts.swap) {
    const admin = keys.keypair("admin");
    const wasmHash = await uploadOnce({ net, kp: admin, file, name: "swap", code: opts.wasm, log });
    const { id, record } = await deployContract(
      net,
      "deploy swap",
      SwapClient.deploy({ ...clientOptions(net, admin), wasmHash, format: "hex" }),
    );
    contracts.swap = { id, deploy_tx: record.hash };
    file.record(record);
    log(`swap contract ${contracts.swap.id}: deployed in ${record.hash}`);
  }
  const long = keys.keypair(spec.long);
  const short = keys.keypair(spec.short);
  const terms: Terms = {
    oracle: file.contract("oracle").id,
    period: spec.period,
    from: spec.from,
    to: spec.to,
    long: long.publicKey(),
    short: short.publicKey(),
    notional: spec.notional,
    cap_bps: spec.capBps,
    token: file.data.native_sac ?? nativeSac(net),
    fallback_at: spec.fallbackAt,
  };
  const { record, result } = await send(
    net,
    `open swap ${spec.name}`,
    swapClient(net, contracts.swap.id, long).open({ terms }),
    [short],
  );
  const swap: SwapRecord = {
    name: spec.name,
    id: Number(result),
    series: SERIES.US_REAL_GDP_SAAR.id,
    period: spec.period,
    from: policyText(spec.from),
    to: policyText(spec.to),
    long: spec.long,
    short: spec.short,
    notional: spec.notional.toString(),
    cap_bps: Number(spec.capBps),
    fallback_at: Number(spec.fallbackAt),
    open_tx: record.hash,
  };
  swaps.push(swap);
  file.record(record);
  log(`swap ${spec.name}: open as #${swap.id} in ${record.hash}`);
  return swap;
}

/**
 * Settles a swap (once) and records both answers behind it. Anyone may send it; here the admin
 * does.
 */
export async function settleSwap(opts: {
  net: Net;
  keys: Keys;
  file: DeploymentFile;
  swap: SwapRecord;
  from: Policy;
  to: Policy;
  log: Log;
}): Promise<NonNullable<SwapRecord["settle"]>> {
  const { net, keys, file, swap, log } = opts;
  if (swap.settle) return swap.settle;
  const admin = keys.keypair("admin");
  const oracle = oracleClient(net, file.contract("oracle").id, admin);
  const ask = async (policy: Policy) =>
    readyAnswer(
      swap.name,
      await read("resolve", oracle.resolve({ series: swap.series, period: swap.period, policy })),
    );
  const client = swapClient(net, file.contract("swap").id, admin);
  const id = BigInt(swap.id);
  const [from, to, revisionBps] = await Promise.all([
    ask(opts.from),
    ask(opts.to),
    read("revision_bps", client.revision_bps({ id })),
  ]);
  const { record } = await send(net, `settle swap ${swap.name}`, client.settle({ id }));
  const {
    paid: amount,
    long_held,
    short_held,
  } = await askUntil(
    () => read("swap", client.swap({ id })),
    (s) => s.paid !== undefined,
  );
  if (typeof amount !== "bigint" || long_held + short_held !== 0n)
    throw new Error(`swap ${swap.name}: not paid out in ${record.hash}`);
  swap.settle = {
    from,
    to,
    revision_bps: Number(revisionBps),
    amount: amount.toString(),
    tx: record.hash,
  };
  file.record(record);
  log(`swap ${swap.name}: ${amount} stroops to the long side in ${record.hash}`);
  return swap.settle;
}
