/** The contracts that ask GitHub about each figure, and the runs that have confirmed some. */
import { confirmingAccounts, type ConfirmationRecord, type Deployment } from "@first-print/chain";
import { confirmFile } from "@first-print/core";
import { isoUtc, link, shortContract, table, thousands, writeTx } from "./format";
import type { Inputs } from "./inputs";

const SITE = "https://bilgin-kocak.github.io/first-print/";
/** The table in docs/DEPLOYMENTS.md has this many runs, the newest first. */
const RUNS = 12;

const run = (c: ConfirmationRecord) =>
  link(`run ${c.run}`, `https://github.com/${c.repository}/actions/runs/${c.run}`);

/** The code that a witness believes: "owner/repository/path@commit", as a link to that version. */
export function believed(workflow: string): string {
  const [, repository, path, commit] = /^([^/]+\/[^/]+)\/(.+)@([0-9a-f]{40})$/.exec(workflow) ?? [];
  if (!repository || !path || !commit) throw new Error(`"${workflow}" doesn't name a commit`);
  const file = path.split("/").at(-1)!;
  return link(
    `\`${file}\` at \`${commit.slice(0, 7)}\``,
    `https://github.com/${repository}/blob/${commit}/${path}`,
  );
}

/** Whose runs have confirmed figures: the account that an answer needs, and any others. */
function confirmedBy(d: Deployment | undefined) {
  const [account] = d?.contracts?.witness?.workflow.split("/") ?? [];
  const all = confirmingAccounts(d?.confirmations ?? []);
  return {
    needed: all.find((a) => a.name === account),
    others: all.filter((a) => a.name !== account),
  };
}
const newest = (d: Deployment, { last }: { last: ConfirmationRecord }) =>
  `${run(last)}, ${isoUtc(last.at).slice(0, 10)}, in ${writeTx(d, last.tx)}`;

/** Both witnesses: whose figures each one checks, and how many GitHub has confirmed to it. */
export function witnessBlock(i: Inputs): string {
  const workflows = new Set<string>();
  const row = (d: Deployment | undefined, oracle: string) => {
    const { needed } = confirmedBy(d);
    if (!d || !needed) throw new Error(`nothing is confirmed for ${oracle}`);
    const { id, workflow } = d.contracts!.witness!;
    workflows.add(workflow);
    return [
      shortContract(d, id),
      oracle,
      `**${thousands(String(needed.figures))}**`,
      newest(d, needed),
    ];
  };
  const { others } = confirmedBy(i.live);
  const page = link("Yours can", `${SITE}#your-account`);
  const rows = [
    row(i.live, "the live oracle"),
    row(i.open, link("a copy of the oracle whose keys are public", `${SITE}#keys`)),
  ];
  return [
    table(
      ["Witness on testnet", "Checks the figures of", "Confirmed by GitHub so far", "Newest"],
      rows,
    ),
    [
      `They believe ${[...workflows].map(believed).join(" and ")} and no other version of our code. These runs are of our own account.`,
      others.length
        ? `Of the live oracle's numbers, ${others.map((a) => `**${a.name}** has confirmed ${a.figures} from another account (${newest(i.live!, a)})`).join(", ")}.`
        : "No other account has confirmed the numbers yet.",
      `${page}: the site opens GitHub with a file of nine lines filled in, and once you commit it, GitHub reads every number again for you.`,
    ].join(" "),
  ].join("\n\n");
}

/** docs/EXAMPLES.md: the workflow with which any GitHub account confirms the live figures. */
export function confirmBlock(i: Inputs): string {
  const witness = i.live?.contracts?.witness;
  if (!witness) throw new Error("the live deployment has no witness");
  return `\`\`\`yaml\n${confirmFile(witness)}\`\`\``;
}

/** What a deployment's witness believes, and the last runs that it took figures from. */
export function confirmationsTable(d: Deployment): string {
  const witness = d.contracts?.witness;
  const all = d.confirmations ?? [];
  if (!witness || all.length === 0) return "GitHub hasn't confirmed a figure yet.";
  return [
    `The witness believes ${believed(witness.workflow)}, and an answer needs a run of GitHub account ${witness.owner}. **${thousands(String(confirmedBy(d).needed?.figures ?? 0))} figures** are confirmed so far. The last runs:`,
    table(
      ["Run on GitHub", "Repository", "New figures", "Shown to the witness", "Transaction"],
      all
        .slice(-RUNS)
        .reverse()
        .map((c) => [run(c), c.repository, String(c.figures), isoUtc(c.at), writeTx(d, c.tx)]),
    ),
  ].join("\n\n");
}
