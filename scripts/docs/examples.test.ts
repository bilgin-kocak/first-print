import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { CoverOutcome } from "@first-print/chain";
import { JOBS_MEASURE, bucketOf, buckets, coverPrice, distance } from "@first-print/core";
import { juneJobsCover } from "../june-jobs-cover";
import {
  aidBlock,
  askJsBlock,
  coverBlock,
  coverOutcome,
  exampleBlocks,
  hedgeBlock,
  noteBlock,
  swapBlock,
} from "./examples";
import { readInputs } from "./inputs";

const inputs = readInputs(resolve(__dirname, "../.."));
const demo = inputs.demo!;

describe("docs/EXAMPLES.md", () => {
  it("prints the script that asks the live witness, and what the records make it say", () => {
    const block = askJsBlock(inputs);
    expect(block).toMatch(/^```js\nimport \{ contract \} from "@stellar\/stellar-sdk";\n/);
    expect(block).toMatch(/It prints:\n\n```\nREPORTS 22 °C\nRECORD 18\.9 °C\n```$/);
    const other = { ...inputs, live: { ...inputs.live!, contracts: demo.contracts! } };
    expect(() => askJsBlock(other)).toThrow("doesn't ask the live witness");
    const none = { ...inputs, days: { ...inputs.days!, vintages: [] } };
    expect(() => askJsBlock(none)).toThrow("asks for PAR_HIGH_TEMP_C 20260415 REPORTS");
  });

  it("shows what each of the storms' two figures decided", () => {
    const rows = (block: string) =>
      block
        .split("\n")
        .filter((l) => l.startsWith("| Hurricane "))
        .map((l) => l.split(" | ").slice(1, 6).join(" | "));
    const block = aidBlock(inputs);
    const line = "920 mb or lower";
    const paid = "**3 families got 10 XLM each**";
    expect(rows(block)).toEqual([
      `1 of 2 | \`FirstPrint\` | UPDATE 920 mb | ${line} | ${paid}`,
      `2 of 2 | \`Label(REPORT)\` | REPORT 932 mb | ${line} | **30 XLM went back to the fund**`,
      `1 of 2 | \`FirstPrint\` | UPDATE 892 mb | ${line} | ${paid}`,
      `2 of 2 | \`Label(REPORT)\` | REPORT 897 mb | ${line} | ${paid}`,
    ]);
    expect(block.match(/\[`[0-9a-f]{10}…`\]\(/g)).toHaveLength(4);

    const aids = (change: Partial<NonNullable<typeof demo.aids>[number]>) => ({
      ...inputs,
      demo: { ...demo, aids: [{ ...demo.aids![0]!, ...change }] },
    });
    const [first, second] = demo.aids![0]!.parts;
    const waiting = aids({ parts: [first!, { ...second!, decided: undefined }] });
    expect(rows(aidBlock(waiting))[1]).toContain("| waits");
    expect(rows(aidBlock(aids({ cmp: "Gte" })))[0]).toContain("920 mb or higher");
    expect(() => aidBlock(aids({ period: 2026001 }))).toThrow("no document of the storm 2026001");
    expect(aidBlock({ ...inputs, demo: { ...demo, aids: undefined } })).toBe(
      "No aid yet: run `pnpm demo`.",
    );
  });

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

  it("shows what each version answered, what the cover cost and what it paid", () => {
    const block = coverBlock(inputs);
    expect(block.split("\n").filter((l) => l.startsWith("| `"))).toEqual([
      "| `FirstPrint` | FIRST 147K | **YES** | what was paid |",
      "| `Label(REV1)` | REV1 14K | **NO** | what can change it |",
      "| `Label(REV2)` | REV2 -13K | **NO** | what can change it |",
    ]);
    expect(block).toMatch(
      /\*\*The answer changed\*\*: the cover cost 33 XLM and paid \*\*100 XLM\*\*\. It settled in \[`[0-9a-f]{10}…`\]/,
    );
    expect(block).toMatch(/Then the buyer got 100 XLM in \[.*, and the writer got 33 XLM in \[/);
    expect(coverBlock({ ...inputs, demo: { ...demo, covers: undefined } })).toBe(
      "No cover yet: run `pnpm demo`.",
    );
    const cover = demo.covers![0]!;
    const without = { ...demo, vintages: demo.vintages.filter((v) => v.label !== "REV1") };
    expect(() => coverBlock({ ...inputs, demo: without })).toThrow(/no figure for Label\(REV1\)/);
    const settled = (outcome: CoverOutcome) =>
      coverOutcome({ ...cover, settle: { outcome, tx: "t" } });
    expect(settled("Stood")).toBe("**The answer stood**: the writer keeps the 33 XLM");
    expect(settled("Refund")).toBe("A version is missing: the buyers get their 33 XLM back");
  });

  it("counts what visitors bought too, and doesn't say that they have collected", () => {
    const [cover] = demo.covers!;
    const came = (outcome: CoverOutcome, sold: string, premiums: string) =>
      coverOutcome({ ...cover!, bought: [], paid: [], settle: { outcome, sold, premiums } });
    const visitors = (outcome: CoverOutcome) => came(outcome, "2000000000", "1000000000");
    expect(visitors("Changed")).toBe(
      "**The answer changed**: the cover cost 100 XLM and pays **200 XLM**",
    );
    expect(visitors("Stood")).toBe("**The answer stood**: the writer keeps the 100 XLM");
    expect(visitors("Refund")).toBe("A version is missing: the buyers get their 100 XLM back");
    const nobody = (outcome: CoverOutcome) => came(outcome, "0", "0");
    expect(nobody("Changed")).toBe("**The answer changed**: nobody had bought cover");
    expect(nobody("Stood")).toBe("**The answer stood**: nobody had bought cover");
    expect(nobody("Refund")).toBe("A version is missing: nobody had bought cover");
  });

  it("asks for the price that Kalshi's settled questions give", () => {
    const { reports } = inputs.answers.jobs;
    const june = reports.find((r) => r.period === "2025-06")!;
    const far = distance(june, "100000", JOBS_MEASURE);
    const price = coverPrice(bucketOf(buckets(reports, JOBS_MEASURE), far));
    expect(juneJobsCover("issuer", 0n).priceBps).toBe(BigInt(price * 100));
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
