import { describe, expect, it } from "vitest";
import { CONFIRM_PATH, confirmFile } from "../src";

const WORKFLOW = `some/repository/.github/workflows/witness.yml@${"0123456789".repeat(4)}`;

describe("confirmFile", () => {
  const lines = confirmFile({ id: "CWITNESS", workflow: WORKFLOW }).split("\n");

  it("calls one version of the code, for one contract, and ends its last line", () => {
    expect(lines.slice(-4)).toEqual([
      "  confirm:",
      `    uses: ${WORKFLOW}`,
      "    with: { contract: CWITNESS }",
      "",
    ]);
  });

  it("may have GitHub sign for it, and may change nothing in the repository", () => {
    expect(lines.filter((l) => l.includes("permissions"))).toEqual([
      "permissions: { contents: read, id-token: write }",
    ]);
  });

  it("starts by itself when it is committed under its own name", () => {
    expect(CONFIRM_PATH).toMatch(/^\.github\/workflows\/[a-z-]+\.yml$/);
    expect(lines).toContain(`  push: { paths: [${CONFIRM_PATH}] }`);
  });
});
