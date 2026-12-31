/** Puts a witness (contracts/witness) beside an oracle. */
import type { Keypair } from "@stellar/stellar-sdk";
import { WitnessClient } from "./clients";
import type { DeploymentFile } from "./deployments";
import type { Net } from "./network";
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
