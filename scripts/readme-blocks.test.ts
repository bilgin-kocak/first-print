import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { readInputs } from "./docs/inputs";
import {
  casesBlock,
  oftenBlock,
  policiesBlock,
  problemBlock,
  stellarBlock,
  stormsBlock,
} from "./docs/overview";
import {
  codeBlock,
  contractsBlock,
  feesBlock,
  readmeBlocks,
  refusedBlock,
  settledBlock,
} from "./readme-blocks";

const inputs = readInputs(resolve(__dirname, ".."));
const demo = inputs.demo!;
const live = inputs.live!;
/** A table's rows without its head. */
const rowsOf = (block: string) =>
  block
    .split("\n")
    .filter((l) => l.startsWith("| "))
    .slice(1);
const tx = "\\[`[0-9a-f]{10}…`\\]\\(https://stellar\\.expert/explorer/testnet/tx/[0-9a-f]{64}\\)";

describe("README.md", () => {
  it("opens with two storms, both figures of each, and the half of the aid that each one decided", () => {
    const played = stormsBlock({ ...inputs, live: undefined });
    const [patricia, melissa, ...rest] = rowsOf(played);
    expect(patricia).toMatch(
      new RegExp(
        `^\\| Hurricane Patricia, October 2015 \\| 920 mb \\| \\*\\*3 families got 10 XLM each\\*\\* in ${tx} \\| 932 mb, 101 days later \\| \\*\\*30 XLM went back to the fund\\*\\* in ${tx} \\|$`,
      ),
    );
    expect(melissa).toMatch(
      /^\| Hurricane Melissa, October 2025 \| 892 mb \| \*\*3 families got 10 XLM each\*\* in .* \| 897 mb, 120 days later \| \*\*3 families got 10 XLM each\*\* in /,
    );
    expect(rest).toEqual([]);
    expect(played).toContain(
      "Of 25 major hurricanes that came ashore since 2015, **19 got another number**",
    );
    expect(played).toContain("with the same line for both: 920 mb or lower.");
    expect(played).toContain("storm figures are attested-only");
  });

  it("takes the aid on the live oracle first, and refuses what isn't one half on each figure", () => {
    const [aid] = demo.aids!;
    const [first, second] = aid!.parts;
    const paid = { ...second!, decided: { ...first!.decided!, tx: "ab".repeat(32) } };
    const onLive = { ...live, aids: [{ ...aid!, parts: [first!, paid] }] };
    // The demo's figures, because the live deployment names its versions the same way.
    const storms = { ...onLive, vintages: demo.vintages };
    expect(stormsBlock({ ...inputs, live: storms })).toContain("`ababababab…`");
    const withParts = (parts: NonNullable<typeof demo.aids>[number]["parts"]) =>
      stormsBlock({
        ...inputs,
        live: undefined,
        demo: { ...demo, aids: [{ ...aid!, parts }] },
      });
    expect(() => withParts([first!])).toThrow(/isn't one half on each figure/);
    expect(() => withParts([first!, { ...second!, threshold: "900" }])).toThrow(
      /no storm aid with one line for both halves/,
    );
    expect(() => stormsBlock({ ...inputs, live: undefined, demo: undefined })).toThrow(
      /no storm aid/,
    );
  });

  it("shows two estimates, the hash behind each, and the opposite answers they paid", () => {
    const [first, second, ...rest] = rowsOf(problemBlock(inputs));
    expect(first).toMatch(
      new RegExp(
        `^\\| Advance \\| 2026-10-29 12:30 UTC \\| \\*\\*3\\.4%\\*\\* \\| ✅ .* on Stellar mainnet \\| \\*\\*NO\\*\\*, settled in ${tx} \\|$`,
      ),
    );
    expect(second).toMatch(
      new RegExp(
        `^\\| Second \\| 2026-11-25 13:30 UTC \\| \\*\\*4\\.3%\\*\\* \\| ✅ .* on Stellar mainnet \\| \\*\\*YES\\*\\*, settled in ${tx} \\|$`,
      ),
    );
    expect(rest).toEqual([]);
    expect(problemBlock(inputs)).toContain("“Above 4.0%?” on testnet");
    expect(() => problemBlock({ ...inputs, demo: undefined })).toThrow(/aren't on record/);
    expect(() => problemBlock({ ...inputs, fixtures: inputs.fixtures.slice(-1) })).toThrow(
      /aren't on record/,
    );
  });

  it("says what the data is for on Stellar in its foundation's words", () => {
    const block = stellarBlock(inputs);
    const { postings } = inputs.demand;
    expect(block).toContain(`“${postings.available}”`);
    expect(block).toContain(`](${postings.source_url})`);
    const changed = {
      ...inputs,
      demand: {
        ...inputs.demand,
        postings: { ...postings, also: "Stablecoins stand to benefit." },
      },
    };
    expect(() => stellarBlock(changed)).toThrow(/doesn't say “tokenized government bonds”/);
  });

  it("counts who builds for this on Stellar and says what Chainlink's feeds there cover", () => {
    const { demand } = inputs;
    const { builders, relief, feeds } = demand;
    const block = stellarBlock(inputs);
    expect(block).toContain(
      `**${relief.accounts} accounts have a repository for crop or weather insurance or for disaster aid on Stellar**, and **${builders.accounts} for a prediction market**`,
    );
    expect(block).toContain(
      `[“nine assets at the time of writing, all priced against USD”](${feeds.source_url})`,
    );
    const more = { ...feeds, quote: "Data Feeds on Stellar mainnet cover ten assets." };
    expect(() => stellarBlock({ ...inputs, demand: { ...demand, feeds: more } })).toThrow(
      /doesn't say “nine assets/,
    );
  });

  it("says how often a later estimate changed a paid answer", () => {
    expect(oftenBlock(inputs)).toContain(
      "After **30 of 44 jobs reports** and **11 of 22 quarters**, a later estimate changed an answer that had already been paid",
    );
  });

  it("gives three real cases, with both figures and what each meant", () => {
    const block = casesBlock(inputs);
    const [storm, bond, market, ...rest] = rowsOf(block);
    expect(market).toMatch(
      /\| 3\.8%, for Q2 2025: settled \*\*NO\*\* \| 4\.3%, a month later: would be \*\*YES\*\* \|$/,
    );
    expect(bond).toMatch(
      /Growth was 2\.93%\..*\| Target 3\.22%: \*\*nothing\*\* owed \| Target 1\.26%: about \*\*€1\.33 billion\*\* owed, two courts said \|/,
    );
    expect(storm).toMatch(
      /waited 101 days for it\. \| 920 mb that evening: would be \*\*\$100 million\*\* \| 932 mb in the final report: \*\*\$50 million\*\* paid \|$/,
    );
    // The policies' code names come later in the README, with the table that explains them.
    expect(block).not.toMatch(/`(FirstPrint|Label|AsOf)/);
    expect(rest).toEqual([]);
    expect(block).toContain("| Real money, without First Print |");
    expect(block).toContain(
      "The same choice is in the terms of $2.19 trillion of US inflation-protected bonds, in the terms behind [**98.8% of everything traded on Kalshi**]",
    );
    expect(block).toContain(
      "in the rules of Polymarket events with **$3.8 billion** traded in a year",
    );
    expect(() => casesBlock({ ...inputs, storms: [] })).toThrow(/a case is incomplete/);
  });

  it("says who writes each policy into a contract by hand today", () => {
    const [first, label, asOf, ...rest] = rowsOf(policiesBlock(inputs));
    expect(first).toMatch(
      /^\| `FirstPrint` \|.*\| \[The US Treasury\]\(.*\), for \$2\.19 trillion of inflation-protected bonds \|$/,
    );
    expect(label).toMatch(
      /^\| `Label\(l\)` \|.*\| \[Kalshi on US growth\]\(.*\), for 14\.6 million contracts: the advance estimate \|$/,
    );
    expect(asOf).toMatch(
      /^\| `AsOf\(t\)` \|.*\| \[Kalshi's general terms\]\(.*\), for 98\.8% of its trading: what stood when the contract ended \|$/,
    );
    expect(rest).toEqual([]);
  });

  it("names the contracts of the live deployment and of the last demo run", () => {
    const block = contractsBlock(inputs);
    for (const c of [
      live.contracts!.oracle!,
      live.contracts!.market!,
      live.contracts!.feed!,
      demo.contracts!.oracle!,
      demo.contracts!.market!,
    ]) {
      expect(block).toContain(
        `[\`${c.id}\`](https://stellar.expert/explorer/testnet/contract/${c.id})`,
      );
      expect(block).toContain(c.deploy_tx);
    }
    expect(contractsBlock({ ...inputs, live: undefined })).toMatch(/doesn't exist yet/);
  });

  it("lists what else settled in the demo, and why two markets refunded", () => {
    const block = settledBlock(inputs);
    const rows = rowsOf(block);
    expect(rows).toHaveLength(9);
    // The first tables have these.
    expect(block).not.toMatch(/Q3 2026 real GDP|Hurricane/);
    for (const row of rows) expect(row).toMatch(new RegExp(`\\| ${tx} \\|$`));
    expect(block).toMatch(/\| `FirstPrint` \| \*\*YES\*\* on INITIAL 4\.3% \|/);
    expect(block).toContain("**VOID**, everyone refunded: nobody is paid on a disputed value");
    expect(block).toContain("**VOID**, everyone refunded: the number it named will never exist");
    expect(block).toContain("**44 XLM** on ADV 3.4%");
    expect(block).toContain("**53 XLM** on SECOND 4.3%");
    expect(block).toContain("**9 XLM** on ADV 3.4% and SECOND 4.3%");
    expect(block).toMatch(
      /\| Cover on .* in June 2025\? \(attested-only figures\) \| `FirstPrint`, `Label\(REV1\)`, `Label\(REV2\)` \| \*\*The answer changed\*\*: the cover cost 33 XLM and paid \*\*100 XLM\*\* \|/,
    );
    expect(block).toMatch(
      /\| Our copy of \[Stellar Hedge\].* \| `20263_FIRST_PRINT` \| \*\*NO\*\* on 3\.4 \|/,
    );
    expect(settledBlock({ ...inputs, demo: { ...demo, demo_steps: undefined } })).toContain(
      "| **VOID**, everyone refunded |",
    );
    expect(settledBlock({ ...inputs, demo: undefined })).toMatch(/run `pnpm demo`/);
  });

  it("lists what the contracts refused in the demo, each with its error and the failed transaction", () => {
    const rows = rowsOf(refusedBlock(inputs));
    expect(rows.map((r) => /`(\w+)` \| \[/.exec(r)?.[1])).toEqual([
      "LabelExists",
      "ThresholdNotMet",
      "BettingClosed",
      "NotDisputed",
    ]);
    for (const row of rows) expect(row).toMatch(new RegExp(`\\| ${tx} \\|$`));
    expect(
      refusedBlock({ ...inputs, demo: { ...demo, txs: demo.txs.filter((t) => !t.refused) } }),
    ).toBe("That run sent no call to be refused.");
    expect(refusedBlock({ ...inputs, demo: undefined })).toMatch(/run `pnpm demo`/);
  });

  it("says what a figure and a settlement cost at most, rounded up", () => {
    const [example] = inputs.costs!.transactions;
    const charged = (operation: string, stroops: string) => ({
      ...example!,
      operation,
      fee_charged_stroops: stroops,
    });
    const transactions = [
      charged("propose", "1000001"),
      charged("propose", "900000"),
      charged("settle", "100000"),
      charged("claim", "90000000"),
    ];
    const block = (some: typeof transactions) =>
      feesBlock({ ...inputs, costs: { source: "", transactions: some } });
    expect(block(transactions)).toContain(
      "**0.11 XLM** to record a figure and **0.01 XLM** to settle a market",
    );
    // Two series, three estimates, four quarters: 24 times 0.11 is 2.64.
    expect(block(transactions)).toMatch(/24 records a year, about 2\.7 XLM at those fees\.$/);
    expect(() => block(transactions.slice(0, 2))).toThrow(/no “settle”/);
    expect(() => feesBlock({ ...inputs, costs: undefined })).toThrow(/no “propose”/);
  });

  it("leads from the live oracle's code to the build GitHub signed", () => {
    const code = codeBlock(inputs);
    expect(code).toContain(
      `stellar contract fetch --network testnet --id ${live.contracts!.oracle!.id} --out-file oracle.wasm`,
    );
    expect(code).toContain("gh attestation verify oracle.wasm --repo bilgin-kocak/first-print");
    expect(code).toContain(live.wasm!.oracle!.sha256);
    expect(codeBlock({ ...inputs, live: undefined })).toBe("No live oracle yet.");
  });

  it("quotes the storm aid from the tested file", () => {
    const { integration } = readmeBlocks(inputs);
    expect(integration).toMatch(/^```rust\n\/\/\/ What the official figures say about a part/);
    expect(integration).toContain("Resolution::Pending if in_time => outcome = Outcome::Waiting");
    expect(integration!.split("\n").length).toBeLessThan(32);
    expect(integration).not.toContain("readme");
    expect(() =>
      readmeBlocks({ ...inputs, examples: { ...inputs.examples, aid: "fn main() {}" } }),
    ).toThrow(/aid.* has no readme markers/);
  });
});
