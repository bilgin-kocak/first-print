/** Puts a witness (contracts/witness) beside an oracle, and reads what GitHub's runs showed it. */
import type { ConfirmedEvent } from "@first-print/bindings/witness";
import type { Keypair } from "@stellar/stellar-sdk";
import { WitnessClient, witnessClient } from "./clients";
import type { DeploymentFile } from "./deployments";
import { emitted } from "./events";
import type { Net } from "./network";
import type { ConfirmationRecord } from "./records";
import { uploadOnce, type Log } from "./stack";
import { clientOptions, deployContract } from "./tx";

export interface WitnessSpec {
  /** The workflow that has to run, at one commit: `owner/repository/.github/workflows/file@sha`. */
  workflow: string;
  /** GitHub's number of the account whose run an answer needs. */
  owner: bigint;
  /** GitHub's public keys. */
  keys: Uint8Array[];
}

/**
 * Deploys the witness for the file's oracle, unless the file has one that wants the same workflow.
 * Nobody has any power over a witness, so any account can deploy it.
 */
export async function deployWitness(o: {
  net: Net;
  kp: Keypair;
  file: DeploymentFile;
  wasm: Uint8Array;
  spec: WitnessSpec;
  log: Log;
}): Promise<string> {
  const { net, kp, file, spec, log } = o;
  const contracts = file.require("contracts");
  if (contracts.witness?.workflow === spec.workflow) return contracts.witness.id;
  const wasmHash = await uploadOnce({ net, kp, file, name: "witness", code: o.wasm, log });
  const { id, record } = await deployContract(
    net,
    "deploy witness",
    WitnessClient.deploy(
      { oracle: file.contract("oracle").id, ...spec },
      { ...clientOptions(net, kp), wasmHash, format: "hex" },
    ),
  );
  const { workflow, owner } = spec;
  contracts.witness = { id, deploy_tx: record.hash, workflow, owner: owner.toString() };
  file.record(record);
  log(`witness ${id}: deployed in ${record.hash}`);
  return id;
}

/** The runs that confirmed something, oldest first, as far back as the RPC node remembers. */
export async function confirmations(net: Net, contract: string): Promise<ConfirmationRecord[]> {
  const client = witnessClient(net, contract);
  const found: ConfirmationRecord[] = [];
  for await (const e of emitted(net, contract, client.confirmedEventFilter())) {
    const event = client.parseEvent(e.topic, e.value) as ConfirmedEvent;
    const { run, claims } = event.data;
    found.push({
      repository: run!.repository,
      run: run!.id.toString(),
      figures: claims!.length,
      at: e.ledgerClosedAt,
      tx: e.txHash,
    });
  }
  return found.reverse();
}
