/** Puts a witness (contracts/witness) beside an oracle. */
import type { Keypair } from "@stellar/stellar-sdk";
import { WitnessClient } from "./clients";
import { deployOnce, type Context } from "./once";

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
export async function deployWitness(
  opts: Omit<Context, "keys"> & { kp: Keypair; wasm: Uint8Array; spec: WitnessSpec },
): Promise<string> {
  const { file, spec } = opts;
  const { workflow, owner } = spec;
  const { id } = await deployOnce({
    ...opts,
    name: "witness",
    deploy: (options) =>
      WitnessClient.deploy({ oracle: file.contract("oracle").id, ...spec }, options),
    also: { workflow, owner: owner.toString() },
    fits: (known) => known.workflow === workflow,
  });
  return id;
}
