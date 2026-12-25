import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { exampleBlocks, hedgeBlock, noteBlock, swapBlock } from "./examples";
import { readInputs } from "./inputs";

const inputs = readInputs(resolve(__dirname, "../.."));
const demo = inputs.demo!;

describe("docs/EXAMPLES.md", () => {
  it("shows what each note paid, and what the same rates mean on $1,000,000", () => {
    const [first, second] = noteBlock(inputs)
      .split("\n")
      .filter((l) => /`(FirstPrint|Label\(SECOND\))`/.test(l));
    expect(first).toMatch(
      /\| ADV 3\.4% \| 1\.00% \+ growth = \*\*4\.40%\*\* \| 44 XLM in \[`[0-9a-f]{10}…`\]\(.*\*\*\$44,000\*\* \|$/,
    );
    expect(second).toMatch(
      /\| SECOND 4\.3% \| 1\.00% \+ growth = \*\*5\.30%\*\* \| 53 XLM in \[`[0-9a-f]{10}…`\]\(.*\*\*\$53,000\*\* \|$/,
    );
    expect(noteBlock({ ...inputs, demo: { ...demo, notes: undefined } })).toBe(
      "No notes yet: run `pnpm demo`.",
    );
  });

  it("shows what the swap on the revision paid, and that it closes the gap between the notes", () => {
    const block = swapBlock(inputs);
    const row = block.split("\n").find((l) => l.startsWith("| #0 in "));
    expect(row).toMatch(
      /\| `FirstPrint`: ADV 3\.4% \| `Label\(SECOND\)`: SECOND 4\.3% \| \*\*\+0\.90%\*\* \| 9 XLM in \[`[0-9a-f]{10}…`\]\(.*\*\*\$9,000\*\* \|$/,
    );
    expect(block).toContain(
      "The note paid 44 XLM and the swap 9 XLM: 53 XLM together, exactly what the second note paid.",
    );
    expect(block).toContain(
      "each side had paid in 50 XLM, and the holder got 59 back, the issuer 41.",
    );
    expect(swapBlock({ ...inputs, demo: { ...demo, swaps: undefined } })).toBe(
      "No swap yet: run `pnpm demo`.",
    );
    const swap = demo.swaps![0]!;
    const wrong = {
      ...demo,
      swaps: [{ ...swap, settle: { ...swap.settle!, amount: "80000000" } }],
    };
    expect(() => swapBlock({ ...inputs, demo: wrong })).toThrow(/don't add up/);
  });

  it("shows the other author's market settling both ways, on the code its author published", () => {
    const block = hedgeBlock(inputs);
    const [first, second] = block.split("\n").filter((l) => l.startsWith("| Is "));
    expect(first).toMatch(
      /^\| Is `20263_FIRST_PRINT` above 4\.0\? \| 3\.4 \| \*\*NO\*\* in \[`[0-9a-f]{10}…`\]\(.* \| 100 XLM in \[`[0-9a-f]{10}…`\]\(/,
    );
    expect(second).toMatch(
      /^\| Is `20263_SECOND` above 4\.0\? \| 4\.3 \| \*\*YES\*\* in \[`[0-9a-f]{10}…`\]\(.* \| 100 XLM in \[`[0-9a-f]{10}…`\]\(/,
    );
    const { hedge } = inputs;
    for (const c of hedge.contracts)
      expect(block).toContain(`https://stellar.expert/explorer/testnet/contract/${c.testnet_id}`);
    expect(hedgeBlock({ ...inputs, demo: { ...demo, hedge: undefined } })).toBe(
      "No market yet: run `pnpm demo`.",
    );
    const changed = {
      ...hedge,
      contracts: hedge.contracts.map((c) => ({ ...c, sha256: "0".repeat(64) })),
    };
    expect(() => hedgeBlock({ ...inputs, hedge: changed })).toThrow(
      /another market\.wasm than the one Stellar Hedge published/,
    );
  });

  it("quotes the swap from the tested file", () => {
    const code = exampleBlocks(inputs)["swap-code"]!;
    expect(code).toMatch(/^```rust\n\/\/\/ How far GDP growth moved/);
    expect(code).toContain("(ask(&t.from), ask(&t.to))");
    expect(code.split("\n").length).toBeLessThan(22);
  });
});
