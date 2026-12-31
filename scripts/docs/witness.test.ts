import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { readInputs } from "./inputs";
import { believed, confirmBlock, confirmationsTable, witnessBlock } from "./witness";

const inputs = readInputs(resolve(__dirname, "../.."));
const live = inputs.live!;
const confirmed = (all = live.confirmations!) => all.reduce((n, c) => n + c.figures, 0);

describe("the witness in the documents", () => {
  it("links the code that a contract believes at its commit, and refuses a name without one", () => {
    const commit = "0123456789abcdef0123456789abcdef01234567";
    const path = ".github/workflows/witness.yml";
    expect(believed(`some/repository/${path}@${commit}`)).toBe(
      `[\`witness.yml\` at \`0123456\`](https://github.com/some/repository/blob/${commit}/${path})`,
    );
    expect(() => believed(`some/repository/${path}@refs/heads/main`)).toThrow(/a commit/);
  });

  it("counts what GitHub has confirmed for each oracle", () => {
    const block = witnessBlock(inputs);
    const [, , first, second] = block.split("\n");
    expect(first).toContain(`| the live oracle | **${confirmed()}** | [run `);
    expect(second).toContain(
      "whose keys are public](https://bilgin-kocak.github.io/first-print/#keys)",
    );
    expect(second).toContain(`| **${confirmed(inputs.open!.confirmations)}** |`);
    expect(block).toContain("No other account has confirmed the numbers yet. [Yours can](");
    // Both have the same code to believe, so it is named once.
    expect(block).toContain(
      `They believe ${believed(live.contracts!.witness!.workflow)} and no other version of our code.`,
    );
    const none = { ...inputs, live: { ...live, confirmations: [] } };
    expect(() => witnessBlock(none)).toThrow("nothing is confirmed for the live oracle");
  });

  it("counts another account's runs by themselves, because an answer doesn't need them", () => {
    const [ours] = live.confirmations!;
    const run = (repository: string, id: string) => ({ ...ours!, repository, run: id, figures: 7 });
    const more = [...live.confirmations!, run("friend/a", "1"), run("friend/b", "2")];
    const block = witnessBlock({ ...inputs, live: { ...live, confirmations: more } });
    expect(block).toContain(`| the live oracle | **${confirmed()}** | [run `);
    expect(block).toContain(
      "**friend** has confirmed 14 from another account ([run 2](https://github.com/friend/b/actions/runs/2), ",
    );
    expect(block).not.toContain("No other account");
    expect(confirmationsTable({ ...live, confirmations: more })).toContain(
      `**${confirmed()} figures** are confirmed so far`,
    );
  });

  it("lists the last runs, the newest first", () => {
    const [run] = live.confirmations!;
    const many = [...Array(15).keys()].map((n) => ({ ...run!, run: String(n), figures: n }));
    const table = confirmationsTable({ ...live, confirmations: many });
    const runs = [...table.matchAll(/\[run (\d+)\]/g)].map(([, n]) => Number(n));
    expect(runs).toEqual([14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3]);
    expect(table).toContain(`**${confirmed(many)} figures** are confirmed so far`);
    expect(confirmationsTable({ ...live, confirmations: [] })).toBe(
      "GitHub hasn't confirmed a figure yet.",
    );
  });

  it("prints a workflow of nine lines that calls the code the live witness believes", () => {
    const { id, workflow } = live.contracts!.witness!;
    const [fence, ...file] = confirmBlock(inputs).split("\n");
    expect([fence, file.pop()]).toEqual(["```yaml", "```"]);
    expect(file).toHaveLength(9);
    expect(file.at(-2)).toBe(`    uses: ${workflow}`);
    expect(file.at(-1)).toBe(`    with: { contract: ${id} }`);
    expect(() => confirmBlock({ ...inputs, live: undefined })).toThrow(/no witness/);
  });
});
