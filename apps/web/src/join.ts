/**
 * How a visitor's own GitHub account comes to confirm our numbers: the page of GitHub's that opens
 * with the workflow filled in, and the accounts whose runs the witness has seen.
 */
import { confirmations } from "@first-print/chain/confirmations";
import type { ConfirmationRecord } from "@first-print/chain/records";
import { CONFIRM_PATH, confirmFile } from "@first-print/core";
import { idOf, netOf } from "./chain";
import type { Deployment } from "./data";

/** "account/repository", out of what somebody typed or an address that they pasted. */
export function repositoryIn(text: string): string | undefined {
  const path = text.trim().replace(/^(https?:\/\/)?(www\.)?github\.com\//i, "");
  const [, account, name] =
    /^([a-z\d](?:-?[a-z\d]){0,38})\/([\w.-]+?)(?:\.git)?(?:[/?#].*)?$/i.exec(path) ?? [];
  return name && !/^\.\.?$/.test(name) ? `${account}/${name}` : undefined;
}

/** GitHub's page for a new file in this repository, with the workflow filled in. */
export const newFileUrl = (
  repository: string,
  branch: string,
  witness: Parameters<typeof confirmFile>[0],
) =>
  `https://github.com/${repository}/new/${encodeURI(branch)}?filename=${encodeURIComponent(CONFIRM_PATH)}&value=${encodeURIComponent(confirmFile(witness))}`;

/** What this part needs from the network. Tests stand in for it. */
export interface JoinNetwork {
  /** The branch that a repository opens with. Nothing if GitHub shows no such repository. */
  branch(repository: string): Promise<string | undefined>;
  /** The runs that the witness has seen since those in the deployment file. */
  news(d: Deployment): Promise<ConfirmationRecord[]>;
}

export const joinNetwork: JoinNetwork = {
  async branch(repository) {
    const r = await fetch(`https://api.github.com/repos/${repository}`);
    if (r.status === 404) return undefined;
    // GitHub answers sixty times an hour. Most repositories open with "main".
    return r.ok ? ((await r.json()) as { default_branch: string }).default_branch : "main";
  },
  news: (d) => confirmations(netOf(d), idOf(d, "witness"), d.confirmations),
};
