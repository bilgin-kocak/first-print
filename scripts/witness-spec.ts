/** What our witness contracts are deployed with (contracts/witness). */
import type { WitnessSpec } from "@first-print/chain";
import { GITHUB_KEYS_URL, signingKeys, type KeyList } from "@first-print/core";
import { fetchJson } from "@first-print/watcher";

/** GitHub's number of the account that this repository belongs to. */
const OWNER = 30844607n;

/** The commit is the one whose witness.yml has to run. GitHub's keys are read from GitHub. */
export async function witnessSpec(commit: string): Promise<WitnessSpec> {
  if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error(`not a whole commit id: ${commit}`);
  return {
    workflow: `bilgin-kocak/first-print/.github/workflows/witness.yml@${commit}`,
    owner: OWNER,
    keys: [...signingKeys(await fetchJson<KeyList>(GITHUB_KEYS_URL)).values()],
  };
}
