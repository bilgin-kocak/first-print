import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { costsBlock, demoBlock, documentsBlock, laborBlock, liveBlock } from "./deployments";
import { readInputs } from "./inputs";

const inputs = readInputs(resolve(__dirname, "../.."));
const { demo, jobs } = inputs;

describe("docs/DEPLOYMENTS.md", () => {
  it("shows June 2025 payrolls as attested-only, with their ALFRED sources", () => {
    const block = laborBlock(inputs);
    for (const change of ["+147K", "+14K", "-13K", "-20K"])
      expect(block).toContain(`**${change}**`);
    expect(block.match(/attested-only, no government hash/g)).toHaveLength(4);
    expect(block).toContain(
      "https://alfred.stlouisfed.org/graph/alfredgraph.csv?id=PAYEMS&vintage_date=2025-07-03",
    );
    expect(laborBlock({ ...inputs, labor: [] })).toMatch(/pnpm fetch:labor/);
  });

  it("puts what Kalshi paid on the first jobs report next to the latest figure", () => {
    const block = laborBlock(inputs);
    expect(block).toMatch(
      /^Kalshi asked the same question, “Will above 0 jobs be added in June 2025\?”/,
    );
    expect(block).toContain(
      `[it paid YES](${jobs.growth.source_url}) on 147,000, on 2025-07-03, after 151,476 contracts.`,
    );
    expect(block).toContain("The latest official figure is **-20K**, which is a NO.");
    expect(() => laborBlock({ ...inputs, jobs: { ...jobs, settled_on: "14,000" } })).toThrow(
      /isn't the first version/,
    );
  });

  it("marks the BEA file that doesn't match its posting as refused", () => {
    expect(documentsBlock(inputs)).toMatch(/gdp3q25-updated\.pdf.*❌ no match: refused/);
  });

  it("says plainly when there is no live deployment", () => {
    expect(liveBlock({ ...inputs, live: undefined })).toMatch(/doesn't exist yet/);
  });

  it("lists the live offers of cover, the open one too", () => {
    const [sold] = inputs.live!.covers!;
    const open = { ...sold!, id: 1, question: "Open?", settle: undefined, price_bps: 5000 };
    const block = liveBlock({ ...inputs, live: { ...inputs.live!, covers: [sold!, open] } });
    const rows = block.split("Cover on answers")[1]!.split("\n").slice(4);
    expect(rows[0]).toMatch(/\| 33 XLM \| .*\*\*The answer changed\*\*/);
    expect(rows[1]).toMatch(/^\| 1 \| Open\? \| .*\| 50 XLM \| .*\| open \| .*\| — \|$/);
  });

  it("marks the transactions that the contracts refused as failed, and no other", () => {
    const refused = demo!.txs.filter((t) => t.refused);
    const block = demoBlock(inputs);
    const failed = block.split("\n").filter((row) => row.endsWith("(failed) |"));
    expect(
      failed.map((row) => refused.filter((t) => row.includes(`/tx/${t.hash})`)).length),
    ).toEqual(refused.map(() => 1));
    expect(block).toContain(`${refused.length} of them were sent to be refused`);
    const none = demoBlock({
      ...inputs,
      demo: { ...demo!, txs: demo!.txs.filter((t) => !t.refused) },
    });
    expect(none).not.toMatch(/\(failed\)|sent to be refused/);
  });

  it("notices a cost report from another run", () => {
    expect(costsBlock(inputs).stale).toBe(false);
    expect(costsBlock({ ...inputs, demo: { ...demo!, txs: [] } }).stale).toBe(true);
  });
});
