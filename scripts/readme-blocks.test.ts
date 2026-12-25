import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { readInputs } from "./docs/inputs";
import { casesBlock, oftenBlock, problemBlock } from "./docs/overview";
import { askBlock, codeBlock, contractsBlock, openBlock, readmeBlocks, settledBlock } from "./readme-blocks";

const inputs = readInputs(resolve(__dirname, ".."));
const demo = inputs.demo!;
const live = inputs.live!;
/** A table's rows without its head. */
const rowsOf = (block: string) => block.split("\n").filter((l) => l.startsWith("| ")).slice(1);
const tx = "\\[`[0-9a-f]{10}…`\\]\\(https://stellar\\.expert/explorer/testnet/tx/[0-9a-f]{64}\\)";

describe("README.md", () => {
  it("opens with two estimates, the hash behind each, and the opposite answers they paid", () => {
    const [first, second, ...rest] = rowsOf(problemBlock(inputs));
    expect(first).toMatch(new RegExp(`^\\| Advance \\| 2026-10-29 12:30 UTC \\| \\*\\*3\\.4%\\*\\* \\| ✅ .* on Stellar mainnet \\| \\*\\*NO\\*\\*, settled in ${tx} \\|$`));
    expect(second).toMatch(new RegExp(`^\\| Second \\| 2026-11-25 13:30 UTC \\| \\*\\*4\\.3%\\*\\* \\| ✅ .* on Stellar mainnet \\| \\*\\*YES\\*\\*, settled in ${tx} \\|$`));
    expect(rest).toEqual([]);
    expect(problemBlock(inputs)).toContain("“Above 4.0%?” on testnet");
    expect(() => problemBlock({ ...inputs, demo: undefined })).toThrow(/aren't on record/);
    expect(() => problemBlock({ ...inputs, fixtures: inputs.fixtures.slice(-1) })).toThrow(/aren't on record/);
  });

  it("says how often a later estimate changed a paid answer", () => {
    expect(oftenBlock(inputs)).toContain("After **30 of 44 jobs reports** and **11 of 22 quarters**, a later estimate changed an answer that had already been paid");
  });

  it("gives one real case for each kind of contract, with both figures and what each meant", () => {
    const block = casesBlock(inputs);
    const [market, bond, storm, index, ...rest] = rowsOf(block);
    expect(market).toMatch(/\| 3\.8%: settled \*\*NO\*\* \| 4\.3%, a month later: would be \*\*YES\*\* \|/);
    expect(bond).toMatch(/Growth was 2\.93%\..*\| Target 3\.22%: \*\*nothing\*\* owed \| Target 1\.26%: about \*\*€1\.33 billion\*\* owed, two courts said \|/);
    expect(storm).toMatch(/\| 920 mb that evening: would be \*\*\$100 million\*\* \| 932 mb in the final report: \*\*\$50 million\*\* paid \| `Label\(REPORT\)`/);
    expect(index).toMatch(/\| \$1\.104: \*\*wrong\*\* for 11 days \| \$1\.166, after a token vote \| `AsOf\(date\)`/);
    expect(rest).toEqual([]);
    expect(block).toContain("None of them used First Print. $2.19 trillion of US inflation-protected bonds, 34.8 million contracts on Kalshi and $8.6 million traded on Polymarket");
    expect(() => casesBlock({ ...inputs, storms: [] })).toThrow(/a case is incomplete/);
  });

  it("names the contracts of the live deployment and of the last demo run, and counts the live versions by tier", () => {
    const block = contractsBlock(inputs);
    for (const c of [live.contracts!.oracle!, live.contracts!.market!, live.contracts!.feed!, demo.contracts!.oracle!, demo.contracts!.swap!]) {
      expect(block).toContain(`[\`${c.id}\`](https://stellar.expert/explorer/testnet/contract/${c.id})`);
      expect(block).toContain(c.deploy_tx);
    }
    const [anchored, attested] = ["GovAnchored", "AttestedOnly"].map((t) => live.vintages.filter((v) => v.tier === t).length);
    expect(block).toContain(`**${anchored! + attested!} versions**`);
    expect(block).toMatch(/From documents whose hash Commerce posted: GDP growth \(\d+\), PCE prices \(\d+\)\. Attested-only: Jobs added \(\d+\), Hurricane pressure \(\d+\)\./);
    expect(contractsBlock({ ...inputs, live: undefined })).toMatch(/doesn't exist yet/);
  });

  it("lists everything that settled in the demo, and why two markets refunded", () => {
    const block = settledBlock(inputs);
    const rows = rowsOf(block);
    expect(rows).toHaveLength(10);
    for (const row of rows) expect(row).toMatch(new RegExp(`\\| ${tx} \\|$`));
    expect(block).toMatch(/\| `FirstPrint` \| \*\*NO\*\* on ADV 3\.4% \|/);
    expect(block).toMatch(/\| `Label\(SECOND\)` \| \*\*YES\*\* on SECOND 4\.3% \|/);
    expect(block).toContain("**VOID**, everyone refunded: nobody is paid on a disputed value");
    expect(block).toContain("**VOID**, everyone refunded: the number it named will never exist");
    expect(block).toContain("**44 XLM** on ADV 3.4%");
    expect(block).toContain("**53 XLM** on SECOND 4.3%");
    expect(block).toContain("**9 XLM** on ADV 3.4% and SECOND 4.3%");
    expect(block).toMatch(/`20263_FIRST_PRINT` \| \*\*NO\*\* on 3\.4 \|/);
    expect(settledBlock({ ...inputs, demo: { ...demo, demo_steps: undefined } })).toContain("| **VOID**, everyone refunded |");
    expect(settledBlock({ ...inputs, demo: undefined })).toMatch(/run `pnpm demo`/);
  });

  it("lists the live markets with the version, the close and the refund date of each", () => {
    const rows = rowsOf(openBlock(inputs));
    expect(rows).toHaveLength(live.markets.length);
    expect(rows[0]).toMatch(/^\| 0 \| Will BEA's third estimate .* \| `Label\(THIRD\)` \| 2026-12-23 13:29 UTC \| 2026-12-28 12:00 UTC \|/);
    const settled = { ...live, markets: [{ ...live.markets[0]!, settle: { state: '{"tag":"Void"}', answer: '{"tag":"Answered","values":[{"tag":"Pending"}]}' } }] };
    expect(openBlock({ ...inputs, live: settled })).toMatch(/\| \*\*VOID\*\* in another account's transaction \|$/);
    expect(openBlock({ ...inputs, live: undefined })).toBe("No live markets yet.");
  });

  it("asks the live oracle from a terminal, with the versions it holds", () => {
    const ask = askBlock(inputs);
    expect(ask).toContain(`--id ${live.contracts!.oracle!.id} \\\n`);
    expect(ask).toContain(`--series US_REAL_GDP_SAAR --period 20263 --policy '"FirstPrint"'\n`);
    expect(ask).toContain('`{"Ready":["34","ADV",1793277000]}` (3.4%)');
    expect(ask).toContain('`{"Ready":["43","SECOND",1795613400]}` (4.3%)');
    expect(ask).toContain(`--id ${live.contracts!.feed!.id} \\\n`);
    expect(ask).toContain(`-- lastprice --asset '{"Other":"20263_SECOND"}'\n`);
    expect(ask).toContain("`430000000000000`: 4.3%, in 14 decimals");
    expect(askBlock({ ...inputs, live: undefined })).toBe("The live oracle doesn't hold both estimates yet.");
  });

  it("leads from the live oracle's code to the build GitHub signed", () => {
    const code = codeBlock(inputs);
    expect(code).toContain(`stellar contract fetch --network testnet --id ${live.contracts!.oracle!.id} --out-file oracle.wasm`);
    expect(code).toContain("gh attestation verify oracle.wasm --repo bilgin-kocak/first-print");
    expect(code).toContain(live.wasm!.oracle!.sha256);
    expect(codeBlock({ ...inputs, live: undefined })).toBe("No live oracle yet.");
  });

  it("quotes the note from the tested file", () => {
    const { integration } = readmeBlocks(inputs);
    expect(integration).toMatch(/^```rust\n\/\/\/ Base rate plus GDP growth/);
    expect(integration).toContain("Resolution::Pending => Err(Error::NotFinalYet)");
    expect(integration!.split("\n").length).toBeLessThan(20);
    expect(integration).not.toContain("readme");
    expect(() => readmeBlocks({ ...inputs, examples: { ...inputs.examples, note: "fn main() {}" } })).toThrow(/note.* has no readme markers/);
  });
});
