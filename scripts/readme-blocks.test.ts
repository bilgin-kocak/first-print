import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { readInputs } from "./docs/inputs";
import {
  casesBlock,
  couponsBlock,
  oftenBlock,
  policiesBlock,
  problemBlock,
  stellarBlock,
} from "./docs/overview";
import {
  askBlock,
  codeBlock,
  contractsBlock,
  feesBlock,
  openBlock,
  readmeBlocks,
  refusedBlock,
  seriesBlock,
  settledBlock,
} from "./readme-blocks";

const files = readInputs(resolve(__dirname, ".."));
const demo = files.demo!;
/**
 * With the figures that were out by December 1, 2026: the hourly job adds the next ones to the file
 * (due.ts). The weather has a test of its own (docs/weather.test.ts).
 */
const live = {
  ...files.live!,
  vintages: files.live!.vintages.filter((v) => v.released_at < Date.UTC(2026, 11, 1) / 1000),
};
const inputs = { ...files, live, days: undefined };
/** A table's rows without its head. */
const rowsOf = (block: string) =>
  block
    .split("\n")
    .filter((l) => l.startsWith("| "))
    .slice(1);
const tx = "\\[`[0-9a-f]{10}…`\\]\\(https://stellar\\.expert/explorer/testnet/tx/[0-9a-f]{64}\\)";

describe("README.md", () => {
  it("opens with two estimates, the hash behind each, and the opposite answers they paid", () => {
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

  it("adds up what the two notes and the swap paid, each with its transaction", () => {
    const block = couponsBlock(inputs);
    expect(block).toMatch(
      /paid \[44 XLM\]\([^)]+\) on the first print and \[53 XLM\]\([^)]+\) on the second estimate, .* paid the \[9 XLM\]\([^)]+\) between them: \*\*44 \+ 9 = 53\*\*\.$/,
    );
    for (const { tx } of [...demo.notes!.map((n) => n.pay!), demo.swaps![0]!.settle!])
      expect(block).toContain(`https://stellar.expert/explorer/testnet/tx/${tx})`);
    const swap = demo.swaps![0]!;
    const wrong = {
      ...demo,
      swaps: [{ ...swap, settle: { ...swap.settle!, amount: "80000000" } }],
    };
    for (const run of [wrong, { ...demo, swaps: undefined }, undefined])
      expect(() => couponsBlock({ ...inputs, demo: run })).toThrow(/aren't on record/);
  });

  it("says what the data is for on Stellar in its foundation's words, and how much government debt is there", () => {
    const block = stellarBlock(inputs);
    const { postings, debt } = inputs.demand;
    expect(block).toContain(`“${postings.available}”`);
    expect(block).toContain(
      "**$1.12 billion** of US Treasury debt and **$319 million** of other governments' debt",
    );
    for (const url of [postings.source_url, debt.source_url]) expect(block).toContain(`](${url})`);
    const changed = {
      ...inputs,
      demand: {
        ...inputs.demand,
        postings: { ...postings, also: "Stablecoins stand to benefit." },
      },
    };
    expect(() => stellarBlock(changed)).toThrow(/doesn't say “tokenized government bonds”/);
  });

  it("counts the prediction markets for Stellar and says what Chainlink's feeds there cover", () => {
    const { demand } = inputs;
    const { builders, feeds } = demand;
    const block = stellarBlock(inputs);
    expect(block).toContain(
      `**${builders.accounts} accounts publish a prediction market for Stellar**, and ${builders.active.accounts} of them have changed theirs since the start of December 2026`,
    );
    expect(block).toContain("came to Stellar in October 2026");
    expect(block).toContain("“nine assets at the time of writing, all priced against USD”");
    for (const url of [feeds.source_url, feeds.launch.source_url])
      expect(block).toContain(`](${url})`);
    const more = { ...feeds, quote: "Data Feeds on Stellar mainnet cover ten assets." };
    expect(() => stellarBlock({ ...inputs, demand: { ...demand, feeds: more } })).toThrow(
      /doesn't say “nine assets/,
    );
  });

  it("says how often a later estimate changed a paid answer", () => {
    expect(oftenBlock(inputs)).toContain(
      "After **30 of 44 jobs reports** and **11 of 22 quarters**, a later estimate changed an answer that had already been paid",
    );
    expect(oftenBlock(inputs)).toContain("Counted by question, that is 74 of 601, or 12%");
    expect(oftenBlock(inputs)).toContain(
      "where the first jobs figure was within 25,000 of the line, 27 of 54 answers did",
    );
  });

  it("gives one real case for each kind of contract, with both figures and what each meant", () => {
    const block = casesBlock(inputs);
    const [pensions, market, index, storm, bond, ...rest] = rowsOf(block);
    expect(pensions).toMatch(
      /\| As first published: the \*\*bonds\*\* stayed on it, .* \| Corrected: about \*\*50 million people\*\* were paid the difference/,
    );
    expect(market).toMatch(
      /\| 3\.8%: settled \*\*NO\*\* \| 4\.3%, a month later: would be \*\*YES\*\* \|/,
    );
    expect(market).toContain("The market settled anyway, on the 3.8% of Q2 2025.");
    expect(bond).toMatch(
      /Growth was 2\.93%\..*\| Target 3\.22%: \*\*nothing\*\* owed \| Target 1\.26%: about \*\*€1\.33 billion\*\* owed, two courts said \|/,
    );
    expect(storm).toMatch(
      /\| 920 mb that evening: would be \*\*\$100 million\*\* \| 932 mb in the final report: \*\*\$50 million\*\* paid \| A contract that names the final report waits for it/,
    );
    expect(index).toMatch(
      /\| \$1\.104: \*\*wrong\*\* for 11 days \| \$1\.166, after a token vote \| A contract that asks for both months as of one date/,
    );
    // The policies' code names come later in the README, with the table that explains them.
    expect(block).not.toMatch(/`(FirstPrint|Label|AsOf)/);
    expect(rest).toEqual([]);
    expect(block).toContain(
      "None of them used First Print. The same choice stands in the terms of $2.19 trillion of US inflation-protected bonds, and in the terms behind [**98.8% of everything traded on Kalshi**]",
    );
    expect(block).toContain(
      "268.5 billion contracts on sports, crypto prices, elections, the weather and more",
    );
    expect(block).toContain(
      "On Polymarket, which pays out on chain, 140 of the 600 largest events of the past year have it in their rules, with **$3.8 billion** traded.",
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
      demo.contracts!.swap!,
      demo.contracts!.cover!,
    ]) {
      expect(block).toContain(
        `[\`${c.id}\`](https://stellar.expert/explorer/testnet/contract/${c.id})`,
      );
      expect(block).toContain(c.deploy_tx);
    }
    expect(contractsBlock({ ...inputs, live: undefined })).toMatch(/doesn't exist yet/);
  });

  it("tells a developer what the live oracle can be asked: series, periods, estimates, units and what stands behind them", () => {
    const block = seriesBlock(inputs);
    const rows = rowsOf(block);
    expect(rows.map((r) => r.split("`")[1])).toEqual([
      "US_REAL_GDP_SAAR",
      "US_PCE_PRICES_SAAR",
      "US_PAYEMS_CHG",
      "NHC_LANDFALL_MB",
    ]);
    expect(rows[0]).toMatch(
      / `34` is 3\.4% \| `20263` is Q3 2026 \| `ADV`, `SECOND`, `THIRD` \| Q4 2025 to Q3 2026 \| BEA's report, whose hash Commerce posted \|$/,
    );
    expect(rows.find((r) => r.includes("US_PAYEMS_CHG"))).toMatch(
      /`147` is 147K \| `202506` is Jun 2025 \| `FIRST`, `REV1`, `REV2`, `BENCH` \| Jun 2025 \| .*\*\*Attested-only\*\* \|$/,
    );
    expect(rows.find((r) => r.includes("NHC_LANDFALL_MB"))).toMatch(
      /`892` is 892 mb \| `2025113` is AL132025, Hurricane Melissa \| .* \| Hurricane Patricia, Hurricane Melissa \| .*\*\*Attested-only\*\* \|$/,
    );
    for (const s of live.series!) {
      const attested = live.vintages.some((v) => v.series === s.id && v.tier === "AttestedOnly");
      expect(rows.find((r) => r.includes(s.id))!.includes("**Attested-only**")).toBe(attested);
    }
    expect(block).toContain(`**${live.vintages.length} versions**`);

    // When the next jobs figure comes, the months in between are still missing.
    const next = {
      ...live.vintages.find((v) => v.series === "US_PAYEMS_CHG")!,
      period: 202612,
      value: "90",
    };
    const later = seriesBlock({ ...inputs, live: { ...live, vintages: [...live.vintages, next] } });
    expect(rowsOf(later).find((r) => r.includes("US_PAYEMS_CHG"))).toMatch(
      /`90` is 90K \| `202612` is Dec 2026 \| .* \| Jun 2025, Dec 2026 \|/,
    );
    expect(seriesBlock({ ...inputs, live: undefined })).toBe("No live oracle yet.");
  });

  it("lists everything that settled in the demo, and why two markets refunded", () => {
    const block = settledBlock(inputs);
    const rows = rowsOf(block);
    expect(rows).toHaveLength(15);
    for (const row of rows) expect(row).toMatch(new RegExp(`\\| ${tx} \\|$`));
    expect(block).toMatch(/\| `FirstPrint` \| \*\*NO\*\* on ADV 3\.4% \|/);
    expect(block).toMatch(/\| `Label\(SECOND\)` \| \*\*YES\*\* on SECOND 4\.3% \|/);
    expect(block).toContain("**VOID**, everyone refunded: nobody is paid on a disputed value");
    expect(block).toContain("**VOID**, everyone refunded: the number it named will never exist");
    expect(block).toContain("**44 XLM** on ADV 3.4%");
    expect(block).toContain("**53 XLM** on SECOND 4.3%");
    expect(block).toContain("**9 XLM** on ADV 3.4% and SECOND 4.3%");
    expect(block).toMatch(
      /\| Cover on .* in June 2025\? \(attested-only figures\) \| `FirstPrint`, `Label\(REV1\)`, `Label\(REV2\)` \| \*\*The answer changed\*\*: the cover cost 33 XLM and paid \*\*100 XLM\*\* \|/,
    );
    expect(block).toMatch(
      /\| Aid after Hurricane Patricia, part 2 of 2 \(attested-only figures\) \| `Label\(REPORT\)` \| \*\*30 XLM went back to the fund\*\* on REPORT 932 mb \|/,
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

  it("lists the live markets with the version, the close and the refund date of each", () => {
    const rows = rowsOf(openBlock(inputs));
    expect(rows).toHaveLength(live.markets.length);
    expect(rows[0]).toMatch(
      /^\| 0 \| Will BEA's third estimate .* \| `Label\(THIRD\)` \| 2026-12-23 13:29 UTC \| 2026-12-28 12:00 UTC \|/,
    );
    const settled = {
      ...live,
      markets: [
        {
          ...live.markets[0]!,
          settle: {
            state: '{"tag":"Void"}',
            answer: '{"tag":"Answered","values":[{"tag":"Pending"}]}',
          },
        },
      ],
    };
    expect(openBlock({ ...inputs, live: settled })).toMatch(
      /\| \*\*VOID\*\* in a transaction that wasn't recorded \|$/,
    );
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
    expect(askBlock({ ...inputs, live: undefined })).toBe(
      "The live oracle doesn't hold both estimates yet.",
    );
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
