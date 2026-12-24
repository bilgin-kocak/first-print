import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { Deployment, MarketRecord } from "@first-print/chain";
import {
  type Inputs,
  answer,
  askBlock,
  costsBlock,
  duration,
  formatValue,
  laborBlock,
  liveBlock,
  noteBlock,
  outcome,
  policy,
  renderBlocks,
  splice,
  xlm,
} from "./readme-blocks";

const root = resolve(__dirname, "..");
const json = <T>(rel: string) => JSON.parse(readFileSync(resolve(root, rel), "utf8")) as T;
const fixtures = json<{ entries: Inputs["fixtures"] }>("fixtures/bea/index.json").entries;
const labor = json<{ entries: Inputs["labor"] }>("fixtures/labor/index.json").entries;
const demo = json<Deployment>("deployments/testnet.json");
const costs = json<NonNullable<Inputs["costs"]>>("docs/costs.json");
const markets = json<Inputs["markets"]>("fixtures/markets/gdp-q3-2026.json");
const court = json<Inputs["court"]>("fixtures/cases/argentina-gdp-2013.json");
const example = readFileSync(resolve(root, "examples/note/src/lib.rs"), "utf8");

const market = (state: string, ans: string): MarketRecord => ({
  name: "m",
  id: 0,
  question: "q",
  series: "US_REAL_GDP_SAAR",
  period: 20263,
  policy: "FirstPrint",
  cmp: "Gt",
  threshold: "40",
  betting_closes_at: 0,
  resolve_by: 0,
  create_tx: "",
  bets: [],
  claims: [],
  settle: { state, answer: ans },
});

describe("formatting", () => {
  it("formats scaled values with their unit", () => {
    expect(formatValue("US_REAL_GDP_SAAR", "43")).toBe("4.3%");
    expect(formatValue("US_REAL_GDP_SAAR", "-3")).toBe("-0.3%");
    expect(formatValue("US_PAYEMS_CHG", "-13")).toBe("-13K");
    expect(() => formatValue("NOPE", "1")).toThrow(/unknown series/);
  });

  it("formats stroops and durations", () => {
    expect(xlm("100000000")).toBe("10");
    expect(xlm("13239")).toBe("0.0013239");
    expect(duration(30)).toBe("30 s");
    expect(duration(3600)).toBe("1 h");
    expect(duration(172800)).toBe("2 d");
  });

  it("reads the settle record the watcher stores", () => {
    const no = market('{"tag":"Resolved","values":[{"tag":"No"}]}', '{"tag":"Answered","values":[{"tag":"Ready","values":["34","ADV","1793277000"]}]}');
    expect(outcome(no)).toBe("NO");
    expect(answer(no)).toBe("ADV 3.4%");
    const voided = market('{"tag":"Void"}', '{"tag":"Answered","values":[{"tag":"Pending"}]}');
    expect(outcome(voided)).toBe("VOID");
    expect(answer(voided)).toBe("Pending");
    expect(policy("AsOf(1797800000)")).toBe("AsOf(2026-12-20 20:53 UTC)");
    expect(policy("Label(THIRD)")).toBe("Label(THIRD)");
  });
});

describe("splice", () => {
  const readme = "a\n<!-- BEGIN generated:x -->\nold\n<!-- END generated:x -->\nb\n";

  it("replaces only the block body and is idempotent", () => {
    const once = splice(readme, { x: "new" });
    expect(once).toBe("a\n<!-- BEGIN generated:x -->\n\nnew\n\n<!-- END generated:x -->\nb\n");
    expect(splice(once, { x: "new" })).toBe(once);
  });

  it("refuses unknown and missing blocks", () => {
    expect(() => splice(readme, {})).toThrow(/nothing generates/);
    expect(() => splice(readme, { x: "1", y: "2" })).toThrow(/lacks generated blocks: y/);
  });
});

describe("fixtures/cases/argentina-gdp-2013.json", () => {
  it("has every figure in the sentence quoted for it, and links to that paragraph", () => {
    for (const f of Object.values(court.figures)) {
      const numbers = (f.quote.match(/\d+\.\d+/g) ?? []).map(Number);
      expect(numbers).toContain(Number(/[\d.]+/.exec(f.value)![0]));
      const judgment = court.judgments.find((j) => j.citation === f.citation);
      expect(f.url).toBe(`${judgment?.url}#para_${f.paragraph}`);
    }
  });
});

describe("blocks from the committed files", () => {
  const inputs: Inputs = { fixtures, labor, demo, costs, markets, court, example };
  const blocks = renderBlocks(inputs);
  const all = Object.values(blocks).join("\n");

  it("prints no hash or contract id that isn't in the inputs", () => {
    const source = JSON.stringify(inputs);
    for (const h of all.match(/\b[0-9a-f]{64}\b/g) ?? []) expect(source).toContain(h);
    for (const id of all.match(/\bC[A-Z2-7]{55}\b/g) ?? []) expect(source).toContain(id);
    for (const short of all.match(/`([0-9a-f]{10})…`/g) ?? []) expect(source).toContain(short.slice(1, 11));
  });

  it("shows June 2025 payrolls as attested-only, with their ALFRED sources", () => {
    expect(blocks.labor).toContain("**+147K**");
    expect(blocks.labor).toContain("**+14K**");
    expect(blocks.labor).toContain("**-13K**");
    expect(blocks.labor).toContain("**-20K**");
    expect(blocks.labor?.match(/attested-only, no government hash/g)).toHaveLength(4);
    expect(blocks.labor).toContain("https://alfred.stlouisfed.org/graph/alfredgraph.csv?id=PAYEMS&vintage_date=2025-07-03");
    expect(laborBlock({ ...inputs, labor: [] })).toMatch(/pnpm fetch:labor/);
  });

  it("states the Q3 2026 revision and the opposite settlements", () => {
    expect(blocks.problem).toContain("**3.4%**");
    expect(blocks.problem).toContain("**4.3%**");
    expect(blocks.problem).toContain("**NO**");
    expect(blocks.problem).toContain("**YES**");
  });

  it("marks the BEA file that doesn't match its posting as refused", () => {
    expect(blocks.documents).toMatch(/gdp3q25-updated\.pdf.*❌ no match: refused/);
  });

  it("says plainly when there is no live deployment", () => {
    expect(liveBlock({ fixtures, labor, markets, court, example })).toMatch(/doesn't exist yet/);
  });

  it("quotes how public markets settled the same quarter, with their sources", () => {
    expect(blocks.evidence).toContain("Will real GDP increase by more than 4.0% in Q3 2026?");
    expect(blocks.evidence).toContain("**NO** at 3.4%");
    expect(blocks.evidence).toContain(markets.kalshi.source_url);
    expect(blocks.evidence).toContain(markets.polymarket.fallback_rule);
  });

  it("shows both readings of the disputed clause, each figure linked to its paragraph", () => {
    const [argentina, courts] = blocks.court!.split("\n").filter((l) => /^\| (Argentina|The courts):/.test(l));
    expect(argentina).toContain(`[3.22%](${court.figures.target_argentina.url})`);
    expect(argentina).toMatch(/\| nothing \|$/);
    expect(courts).toContain(`[1.26%](${court.figures.target_courts.url})`);
    expect(courts).toContain(`[€1.33 billion](${court.figures.payment.url}), plus interest`);
    for (const j of court.judgments) expect(blocks.court).toContain(`[${j.citation}](${j.url})`);
    expect(() => renderBlocks({ ...inputs, court: { ...court, judgments: [] } })).toThrow(/both judgments/);
  });

  it("shows what each note paid, and what the same rates mean on $1,000,000", () => {
    const [first, second] = blocks.note!.split("\n").filter((l) => /`(FirstPrint|Label\(SECOND\))`/.test(l));
    expect(first).toMatch(/\| ADV 3\.4% \| 1\.00% \+ growth = \*\*4\.40%\*\* \| 44 XLM in \[`[0-9a-f]{10}…`\]\(.*\*\*\$44,000\*\* \|$/);
    expect(second).toMatch(/\| SECOND 4\.3% \| 1\.00% \+ growth = \*\*5\.30%\*\* \| 53 XLM in \[`[0-9a-f]{10}…`\]\(.*\*\*\$53,000\*\* \|$/);
    expect(noteBlock({ ...inputs, demo: { ...demo, notes: undefined } })).toBe("No notes yet: run `pnpm demo`.");
  });

  it("asks the live oracle from a terminal, with the versions it holds", () => {
    const live = json<Deployment>("deployments/testnet-live.json");
    const ask = askBlock({ ...inputs, live });
    expect(ask).toContain(`--id ${live.contracts!.oracle!.id} \\\n`);
    expect(ask).toContain(`--series US_REAL_GDP_SAAR --period 20263 --policy '"FirstPrint"'\n`);
    expect(ask).toContain('`{"Ready":["34","ADV",1793277000]}` (3.4%)');
    expect(ask).toContain('`{"Ready":["43","SECOND",1795613400]}` (4.3%)');
    expect(askBlock({ ...inputs, live: undefined })).toBe("The live oracle doesn't hold both estimates yet.");
  });

  it("quotes the example contract from the tested file", () => {
    expect(blocks.integration).toMatch(/^```rust\n\/\/\/ Base rate plus GDP growth/);
    expect(blocks.integration).toContain("Resolution::Pending => Err(Error::NotFinalYet)");
    expect(blocks.integration!.split("\n").length).toBeLessThan(20);
    expect(blocks.integration).not.toContain("readme");
    expect(() => renderBlocks({ ...inputs, example: "fn main() {}" })).toThrow(/no readme markers/);
  });

  it("notices a cost report from another run", () => {
    expect(costsBlock(inputs).stale).toBe(false);
    expect(costsBlock({ ...inputs, demo: { ...demo, txs: [] } }).stale).toBe(true);
  });
});
