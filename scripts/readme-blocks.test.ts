import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { Deployment, MarketRecord } from "@first-print/chain";
import {
  type Inputs,
  answer,
  askBlock,
  codeBlock,
  costsBlock,
  duration,
  formatValue,
  hedgeBlock,
  laborBlock,
  liveBlock,
  noteBlock,
  outcome,
  policy,
  renderBlocks,
  splice,
  swapBlock,
  xlm,
} from "./readme-blocks";

const root = resolve(__dirname, "..");
const json = <T>(rel: string) => JSON.parse(readFileSync(resolve(root, rel), "utf8")) as T;
const fixtures = json<{ entries: Inputs["fixtures"] }>("fixtures/bea/index.json").entries;
const labor = json<{ entries: Inputs["labor"] }>("fixtures/labor/index.json").entries;
const demo = json<Deployment>("deployments/testnet.json");
const costs = json<NonNullable<Inputs["costs"]>>("docs/costs.json");
const markets = json<Inputs["markets"]>("fixtures/markets/gdp-q3-2026.json");
const answers = json<Inputs["answers"]>("fixtures/markets/revised-answers.json");
const cancelled = json<Inputs["cancelled"]>("fixtures/markets/gdp-q3-2025.json");
const jobs = json<Inputs["jobs"]>("fixtures/markets/jobs-june-2025.json");
const totals = json<Inputs["totals"]>("fixtures/markets/kalshi-totals.json");
const onChain = json<Inputs["onChain"]>("fixtures/markets/polymarket-totals.json");
const treasury = json<Inputs["treasury"]>("fixtures/rules/us-tips.json");
const indices = json<Inputs["indices"]>("fixtures/rules/inflation-swaps.json");
const guide = json<Inputs["guide"]>("fixtures/rules/bls-price-adjustment.json");
const feed = json<Inputs["feed"]>("fixtures/feeds/chainlink-us-gdp.json");
const revision = json<Inputs["revision"]>("fixtures/feeds/ampleforth-bea-revision.json");
const hedge = json<Inputs["hedge"]>("fixtures/third-party/stellar-hedge/source.json");
const court = json<Inputs["court"]>("fixtures/cases/argentina-gdp-2013.json");
const examples = {
  note: readFileSync(resolve(root, "examples/note/src/lib.rs"), "utf8"),
  swap: readFileSync(resolve(root, "examples/swap/src/lib.rs"), "utf8"),
};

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
  const evidence = { markets, answers, cancelled, jobs, totals, onChain, treasury, indices, guide, feed, revision, hedge, court };
  const inputs: Inputs = { fixtures, labor, demo, costs, ...evidence, examples };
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

  it("puts what Kalshi paid on the first jobs report next to the latest figure", () => {
    expect(blocks.labor).toMatch(/^Kalshi asked the same question, “Will above 0 jobs be added in June 2025\?”/);
    expect(blocks.labor).toContain(`[it paid YES](${jobs.growth.source_url}) on 147,000, on 2025-07-03, after 151,476 contracts.`);
    expect(blocks.labor).toContain("The latest official figure is **-20K**, which is a NO.");
    expect(() => laborBlock({ ...inputs, jobs: { ...jobs, settled_on: "14,000" } })).toThrow(/isn't the first version/);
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
    expect(liveBlock({ fixtures, labor, ...evidence, examples })).toMatch(/doesn't exist yet/);
  });

  it("shows what paid on the quarter whose advance estimate was cancelled", () => {
    const rows = blocks.cancelled!.split("\n").filter((l) => l.startsWith("| "));
    expect(rows[0]).toMatch(/^\| “More than 4\.0%” in Q3 2025\?/);
    expect(rows[1]).toMatch(/round 5 \| updated 2025-10-30 12:34 UTC \| 3\.8% \| NO \|$/);
    expect(rows[2]).toMatch(/KXGDP-25OCT30-T4\.0.* \| settled 2025-11-24 20:42 UTC \| 3\.8% \| \*\*NO\*\* \|$/);
    expect(rows[3]).toMatch(/\| released 2025-12-23 13:30 UTC \| \*\*4\.3%\*\* \| \*\*YES\*\* \|$/);
    expect(rows[4]).toMatch(/First Print, `Label\(ADV\)` \| settled in .* \| none: `Unavailable` \| \*\*VOID\*\*, every stake refunded \|$/);
    expect(rows[5]).toMatch(/First Print, `FirstPrint` \| settled in .* \| INITIAL 4\.3% \| \*\*YES\*\* \|$/);
    expect(rows).toHaveLength(6);
    expect(blocks.cancelled).toMatch(/\$764,541 traded, had named the same estimate\. It waited, and closed on 2025-12-23 16:40 UTC, after BEA's first figure\./);
    const wrong = { ...cancelled, kalshi: { ...cancelled.kalshi, settled_on: "3.7" } };
    expect(() => renderBlocks({ ...inputs, cancelled: wrong })).toThrow(/3\.7% isn't what BEA had published/);
    expect(() => renderBlocks({ ...inputs, feed: { ...feed, rounds: [] } })).toThrow(/incomplete/);
  });

  it("shows what a live contract divided before and after BEA moved its base year", () => {
    const rows = blocks.revision!.split("\n").filter((l) => l.startsWith("| "));
    expect(rows).toHaveLength(4);
    expect(rows[1]).toMatch(/^\| until \[2023-10-02\]\(.*\) \| 127\.178 ÷ 109\.195 \| \$1\.165 \| both 2012 \|$/);
    expect(rows[2]).toMatch(/^\| \*\*11 runs\*\* from \[2023-10-03\]\(.*\) \| 120\.551 ÷ 109\.195 \| \*\*\$1\.104\*\* \| \*\*2017 over 2012\*\* \|$/);
    expect(rows[3]).toMatch(/^\| from \[2023-10-14\]\(.*\) \| 120\.551 ÷ 103\.422 \| \$1\.166 \| both 2017 \|$/);
    expect(blocks.revision).toContain("In 6 of the 11 runs the price was already within 2% of the right target, and the contract still added 898,851 AMPL to holders' balances.");
    for (const tx of [revision.proposal.created_tx, revision.proposal.executed_tx]) expect(blocks.revision).toContain(`https://etherscan.io/tx/${tx}`);
    expect(blocks.revision).toContain(`[“${revision.bea.quote}”](${revision.bea.url})`);
    expect(() => renderBlocks({ ...inputs, revision: { ...revision, runs: revision.runs.slice(5) } })).toThrow(/days around BEA's change/);
  });

  it("opens with how often the version decides and how much already depends on it", () => {
    expect(blocks.uses).toContain("After [30 of 44 US jobs reports](#a-revision-often-changes-an-answer-that-was-already-paid) and 11 of 22 quarters of GDP growth, a later estimate changed an answer that Kalshi had already paid.");
    expect(blocks.uses).toMatch(
      /\$2\.19 trillion of US inflation-protected bonds, 34\.8 million Kalshi contracts and \$8\.6 million traded on Polymarket depend on a choice of version, written as \[a sentence\]\(#the-rule-is-usually-a-sentence\)\. None of them use First Print\.$/,
    );
  });

  it("counts the paid answers that a later estimate changed, and dates the count", () => {
    const rows = blocks.answers!.split("\n").filter((l) => l.startsWith("| "));
    expect(rows.slice(1)).toEqual([
      "| Jobs added in a month, Mar 2023 to Oct 2026 | **30 of 44** reports | 56 of 409 | 3.6 of 19.8 million |",
      "| Real GDP growth in a quarter, Q2 2021 to Q3 2026 | **11 of 22** quarters | 18 of 192 | 2.3 of 14.9 million |",
    ]);
    expect(blocks.answers).toContain(`read on ${answers.retrieved_at.slice(0, 10)}`);
    expect(blocks.answers).toContain("(fixtures/markets/revised-answers.json)");
  });

  it("quotes the rules that money already follows, with their sources", () => {
    expect(blocks.rules).toContain("$2.19 trillion");
    for (const quote of [treasury.regulation.revised, treasury.regulation.kept, markets.kalshi.rule, jobs.growth.rule, markets.polymarket.fallback_rule, indices.missing_month.quote]) {
      expect(blocks.rules).toContain(`“${quote}”`);
    }
    for (const url of [treasury.regulation.source_url, markets.kalshi.source_url, markets.polymarket.page_url, indices.list.source_url, indices.missing_month.source_url]) {
      expect(blocks.rules).toContain(url);
    }
    expect(blocks.rules).toContain("67 of the 73 index names");
    expect(blocks.rules).toMatch(/Kalshi, on 206 US GDP markets with 14,603,540 contracts.*`Label\(ADV\)`/);
    expect(blocks.rules).toMatch(/Kalshi, on 441 US jobs markets with 20,237,676 contracts.*`FirstPrint`/);
    expect(blocks.rules).toMatch(/Polymarket, on 18 events on US growth with \$8,590,376 traded.*every rule leaves out later revisions.*`FirstPrint`/);
    const { name, asset_code, asset_issuer, accounts, toml_url } = treasury.on_stellar;
    expect(blocks.rules).toContain(`[${name}](https://stellar.expert/explorer/public/asset/${asset_code}-${asset_issuer})`);
    expect(blocks.rules).toContain(`[its issuer's file](${toml_url})`);
    expect(blocks.rules).toContain(`${accounts} approved accounts`);
    expect(blocks.rules).toContain("“EUR - Excluding Tobacco-Non-revised Consumer Price Index” is one index, “EUR - Excluding Tobacco-Revised Consumer Price Index” is another");
    expect(blocks.rules).toContain("None of them use First Print.");
    expect(() => renderBlocks({ ...inputs, indices: { ...indices, both: [] } })).toThrow(/no revised and non-revised/);
  });

  it("puts the statistics agency's advice to contract writers next to the policies that follow it", () => {
    const row = blocks.rules!.split("\n").find((l) => l.includes("producer price index"))!;
    expect(row).toContain("agreements “with a lifetime worth in the trillions of dollars”");
    expect(row).toContain("“the latest version of the PPI data published as of the date specified”");
    expect(row).toContain(guide.version);
    expect(row).toContain(guide.source_url);
    expect(row).toMatch(/\| `AsOf\(t\)` with a date\. Without one, `FirstPrint` or a later `Label` \|$/);
    expect(blocks.rules).toContain("read on 2026-12-24 in a web reader, because bls.gov refuses scripts");
    expect(() => renderBlocks({ ...inputs, guide: { ...guide, size: "BLS gives no estimate." } })).toThrow(/doesn't say “with a lifetime worth/);
  });

  it("counts the feed's revisions apart from its new quarters", () => {
    expect(blocks.feed).toContain("**14 times** since 2025-08-23. 5 times BEA had published a new quarter. **9 times");
    expect(blocks.feed).toMatch(/\| 19 \| 3\.4% \| 2026-10-29 12:33 UTC \| \*\*NO\*\* \| Q3 2026, advance estimate \|\n\| 20 \| 4\.3% \| 2026-11-25 13:32 UTC \| \*\*YES\*\* \| Q3 2026, second estimate \|/);
    expect(() => renderBlocks({ ...inputs, feed: { ...feed, rounds: feed.rounds.slice(0, 19) } })).toThrow(/two answers/);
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

  it("shows what the swap on the revision paid, and that it closes the gap between the notes", () => {
    const row = blocks.swap!.split("\n").find((l) => l.startsWith("| #0 in "));
    expect(row).toMatch(/\| `FirstPrint`: ADV 3\.4% \| `Label\(SECOND\)`: SECOND 4\.3% \| \*\*\+0\.90%\*\* \| 9 XLM in \[`[0-9a-f]{10}…`\]\(.*\*\*\$9,000\*\* \|$/);
    expect(blocks.swap).toContain("The note paid 44 XLM and the swap 9 XLM: 53 XLM together, exactly what the second note paid.");
    expect(swapBlock({ ...inputs, demo: { ...demo, swaps: undefined } })).toBe("No swap yet: run `pnpm demo`.");
    const swap = demo.swaps![0]!;
    const wrong = { ...demo, swaps: [{ ...swap, settle: { ...swap.settle!, amount: "80000000" } }] };
    expect(() => swapBlock({ ...inputs, demo: wrong })).toThrow(/don't add up/);
  });

  it("shows the other author's market settling both ways, on the code its author published", () => {
    const [first, second] = blocks.hedge!.split("\n").filter((l) => l.startsWith("| Is "));
    expect(first).toMatch(/^\| Is `20263_FIRST_PRINT` above 4\.0\? \| 3\.4 \| \*\*NO\*\* in \[`[0-9a-f]{10}…`\]\(.* \| 100 XLM in \[`[0-9a-f]{10}…`\]\(/);
    expect(second).toMatch(/^\| Is `20263_SECOND` above 4\.0\? \| 4\.3 \| \*\*YES\*\* in \[`[0-9a-f]{10}…`\]\(.* \| 100 XLM in \[`[0-9a-f]{10}…`\]\(/);
    for (const c of hedge.contracts) expect(blocks.hedge).toContain(`https://stellar.expert/explorer/testnet/contract/${c.testnet_id}`);
    expect(hedgeBlock({ ...inputs, demo: { ...demo, hedge: undefined } })).toBe("No market yet: run `pnpm demo`.");
    const changed = { ...hedge, contracts: hedge.contracts.map((c) => ({ ...c, sha256: "0".repeat(64) })) };
    expect(() => hedgeBlock({ ...inputs, hedge: changed })).toThrow(/another market\.wasm than the one Stellar Hedge published/);
  });

  it("leads from the live oracle's code to the build GitHub signed", () => {
    const live = json<Deployment>("deployments/testnet-live.json");
    const code = codeBlock({ ...inputs, live });
    expect(code).toContain(`stellar contract fetch --network testnet --id ${live.contracts!.oracle!.id} --out-file oracle.wasm`);
    expect(code).toContain("gh attestation verify oracle.wasm --repo bilgin-kocak/first-print");
    expect(code).toContain(live.wasm!.oracle!.sha256);
    expect(codeBlock({ ...inputs, live: undefined })).toBe("No live oracle yet.");
  });

  it("asks the live oracle from a terminal, with the versions it holds", () => {
    const live = json<Deployment>("deployments/testnet-live.json");
    const ask = askBlock({ ...inputs, live });
    expect(ask).toContain(`--id ${live.contracts!.oracle!.id} \\\n`);
    expect(ask).toContain(`--series US_REAL_GDP_SAAR --period 20263 --policy '"FirstPrint"'\n`);
    expect(ask).toContain('`{"Ready":["34","ADV",1793277000]}` (3.4%)');
    expect(ask).toContain('`{"Ready":["43","SECOND",1795613400]}` (4.3%)');
    expect(ask).toContain(`--id ${live.contracts!.feed!.id} \\\n`);
    expect(ask).toContain(`-- lastprice --asset '{"Other":"20263_SECOND"}'\n`);
    expect(ask).toContain("`430000000000000`: 4.3%, in 14 decimals");
    expect(askBlock({ ...inputs, live: undefined })).toBe("The live oracle doesn't hold both estimates yet.");
  });

  it("quotes the example contracts from the tested files", () => {
    expect(blocks.integration).toMatch(/^```rust\n\/\/\/ Base rate plus GDP growth/);
    expect(blocks.integration).toContain("Resolution::Pending => Err(Error::NotFinalYet)");
    expect(blocks.integration!.split("\n").length).toBeLessThan(20);
    expect(blocks.integration).not.toContain("readme");
    expect(blocks["swap-code"]).toMatch(/^```rust\n\/\/\/ How far GDP growth moved/);
    expect(blocks["swap-code"]).toContain("(ask(&t.from), ask(&t.to))");
    expect(blocks["swap-code"]!.split("\n").length).toBeLessThan(22);
    expect(() => renderBlocks({ ...inputs, examples: { ...examples, note: "fn main() {}" } })).toThrow(/note.* has no readme markers/);
  });

  it("notices a cost report from another run", () => {
    expect(costsBlock(inputs).stale).toBe(false);
    expect(costsBlock({ ...inputs, demo: { ...demo, txs: [] } }).stale).toBe(true);
  });
});
