/** The contracts that ask GitHub about each figure, and the runs that have confirmed some. */
import type { ConfirmationRecord, Deployment } from "@first-print/chain";
import { isoUtc, link, shortContract, table, thousands, writeTx } from "./format";
import type { Inputs } from "./inputs";

const SITE = "https://bilgin-kocak.github.io/first-print/";
/** The table in docs/DEPLOYMENTS.md has this many runs, the newest first. */
const RUNS = 12;

const run = (c: ConfirmationRecord) =>
  link(`run ${c.run}`, `https://github.com/${c.repository}/actions/runs/${c.run}`);
const figures = (all: ConfirmationRecord[]) =>
  thousands(String(all.reduce((n, c) => n + c.figures, 0)));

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

/** Both witnesses: whose figures each one checks, and how many GitHub has confirmed to it. */
export function witnessBlock(i: Inputs): string {
  const row = (d: Deployment | undefined, oracle: string) => {
    const witness = d?.contracts?.witness;
    const all = d?.confirmations ?? [];
    const last = all.at(-1);
    if (!d || !witness || !last) throw new Error(`nothing is confirmed for ${oracle}`);
    return [
      shortContract(d, witness.id),
      oracle,
      `**${figures(all)}**`,
      `${run(last)}, ${isoUtc(last.at).slice(0, 10)}, in ${writeTx(d, last.tx)}`,
    ];
  };
  return table(
    ["Witness on testnet", "Checks the figures of", "Confirmed by GitHub so far", "Newest"],
    [
      row(i.live, "the live oracle"),
      row(i.open, link("a copy of the oracle whose keys are public", `${SITE}#keys`)),
    ],
  );
}

/** docs/EXAMPLES.md: the workflow with which any GitHub account confirms the live figures. */
export function confirmFile(i: Inputs): string {
  const witness = i.live?.contracts?.witness;
  if (!witness) throw new Error("the live deployment has no witness");
  return [
    "```yaml",
    "name: confirm",
    "on:",
    "  workflow_dispatch:",
    '  schedule: [{ cron: "15 9 * * *" }]',
    "permissions: { contents: read, id-token: write }",
    "jobs:",
    "  confirm:",
    `    uses: ${witness.workflow}`,
    `    with: { contract: ${witness.id} }`,
    "```",
  ].join("\n");
}

/** What a deployment's witness believes, and the last runs that it took figures from. */
export function confirmationsTable(d: Deployment): string {
  const witness = d.contracts?.witness;
  const all = d.confirmations ?? [];
  if (!witness || all.length === 0) return "GitHub hasn't confirmed a figure yet.";
  return [
    `The witness believes ${believed(witness.workflow)}, and an answer needs a run of GitHub account ${witness.owner}. **${figures(all)} figures** are confirmed so far. The last runs:`,
    table(
      ["Run on GitHub", "Repository", "New figures", "Shown to the witness", "Transaction"],
      all
        .slice(-RUNS)
        .reverse()
        .map((c) => [run(c), c.repository, String(c.figures), isoUtc(c.at), writeTx(d, c.tx)]),
    ),
  ].join("\n\n");
}
