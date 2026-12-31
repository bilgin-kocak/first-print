/** Where GitHub looks for `confirmFile` in the repository that has it. */
export const CONFIRM_PATH = ".github/workflows/first-print.yml";

/**
 * The workflow with which any GitHub account has the figures of an oracle read again and signed
 * for, and shown to its witness. It starts when it is committed, and then once a day.
 */
export const confirmFile = (witness: {
  id: string;
  /** What the witness believes: `owner/repository/.github/workflows/file@commit`. */
  workflow: string;
}): string =>
  [
    "on:",
    `  push: { paths: [${CONFIRM_PATH}] }`,
    '  schedule: [{ cron: "15 9 * * *" }]',
    "  workflow_dispatch:",
    "permissions: { contents: read, id-token: write }",
    "jobs:",
    "  confirm:",
    `    uses: ${witness.workflow}`,
    `    with: { contract: ${witness.id} }`,
    "",
  ].join("\n");
