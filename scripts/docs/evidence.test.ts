import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  answersBlock,
  buildersBlock,
  cancelledBlock,
  correctionBlock,
  courtBlock,
  feedBlock,
  landfallsBlock,
  payoutsBlock,
  revisionBlock,
  rulesBlock,
  stormBlock,
  termsBlock,
} from "./evidence";
import { readInputs } from "./inputs";

const inputs = readInputs(resolve(__dirname, "../.."));
const {
  answers,
  bond,
  cancelled,
  correction,
  court,
  feed,
  guide,
  indices,
  jobs,
  markets,
  revision,
  storms,
  terms,
  treasury,
} = inputs;
const rowsOf = (block: string) => block.split("\n").filter((l) => l.startsWith("| "));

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

describe("docs/EVIDENCE.md", () => {
  it("counts the paid answers that a later estimate changed, and dates the count", () => {
    const block = answersBlock(inputs);
    expect(rowsOf(block).slice(1, 3)).toEqual([
      "| Jobs added in a month, Mar 2023 to Oct 2026 | **30 of 44** reports | 56 of 409 | 3.6 of 19.8 million |",
      "| Real GDP growth in a quarter, Q2 2021 to Q3 2026 | **11 of 22** quarters | 18 of 192 | 2.3 of 14.9 million |",
    ]);
    expect(block).toContain(`read on ${answers.retrieved_at.slice(0, 10)}`);
    expect(block).toContain("(fixtures/markets/revised-answers.json)");
    // The same questions again, by how close they were.
    expect(rowsOf(block).slice(4)).toEqual([
      "| Within 25,000 of the line | **50%**, 27 of 54 | Within 0.2 points of the line | **63%**, 10 of 16 |",
      "| 25,000 to 50,000 away | **33%**, 18 of 54 | 0.2 to 0.5 points away | **22%**, 5 of 23 |",
      "| 50,000 to 100,000 away | **9%**, 9 of 95 | 0.5 to 1 point away | **9%**, 3 of 32 |",
      "| Further away | **1%**, 2 of 206 | Further away | **0%**, 0 of 121 |",
    ]);
  });

  it("shows how much is traded under terms that leave out later revisions, on every kind of market", () => {
    const block = termsBlock(inputs);
    expect(block).toContain(
      "**The other 198 all leave out later revisions, and 98.8% of everything traded on Kalshi is under them.** Of these, 194 use the same sentence:",
    );
    expect(block).toContain(`> “${terms.kalshi.read.sentence}”`);
    expect(block).toContain("| Sports | 176.9 billion | 99.4% |");
    expect(block).toContain("| Politics | 1.5 billion | 62.9% |");
    const rows = rowsOf(block).filter((r) => r.includes("polymarket.com"));
    expect(rows.map((r) => r.split(" | ").filter((_, n) => n !== 3))).toEqual([
      [
        "| What stands when the market is settled",
        "128",
        "$3.5 billion",
        "`AsOf(t)`, with `t` at the settlement |",
      ],
      [
        "| What stands when the market's time is up",
        "9",
        "$220.4 million",
        "`AsOf(t)`, with `t` at the end of that time |",
      ],
      ["| What is published first", "3", "$134.4 million", "`FirstPrint` |"],
    ]);
    for (const { example } of terms.polymarket.rules)
      expect(block).toContain(
        `(https://polymarket.com/event/${example.slug}): “${example.sentence}”`,
      );
    expect(block).toContain("read on 2026-12-25 10:51 UTC");
  });

  it("doesn't claim that all terms leave out revisions once one of them doesn't", () => {
    const { kalshi, polymarket } = terms;
    const open = {
      ...terms,
      kalshi: { ...kalshi, read: { ...kalshi.read, without: [["OPEN", 5] as [string, number]] } },
    };
    expect(() => termsBlock({ ...inputs, terms: open })).toThrow(/need words of their own/);
    expect(() =>
      termsBlock({
        ...inputs,
        terms: { ...terms, polymarket: { ...polymarket, unsorted: ["odd"] } },
      }),
    ).toThrow(/need words of their own/);
  });

  it("shows what paid on the quarter whose advance estimate was cancelled", () => {
    const block = cancelledBlock(inputs);
    const rows = rowsOf(block);
    expect(rows[0]).toMatch(/^\| “More than 4\.0%” in Q3 2025\?/);
    expect(rows[1]).toMatch(/round 5 \| updated 2025-10-30 12:34 UTC \| 3\.8% \| NO \|$/);
    expect(rows[2]).toMatch(
      /KXGDP-25OCT30-T4\.0.* \| settled 2025-11-24 20:42 UTC \| 3\.8% \| \*\*NO\*\* \|$/,
    );
    expect(rows[3]).toMatch(/\| released 2025-12-23 13:30 UTC \| \*\*4\.3%\*\* \| \*\*YES\*\* \|$/);
    expect(rows[4]).toMatch(
      /First Print, `Label\(ADV\)` \| settled in .* \| none: `Unavailable` \| \*\*VOID\*\*, every stake refunded \|$/,
    );
    expect(rows[5]).toMatch(
      /First Print, `FirstPrint` \| settled in .* \| INITIAL 4\.3% \| \*\*YES\*\* \|$/,
    );
    expect(rows).toHaveLength(6);
    expect(block).toMatch(
      /\$764,541 traded, had named the same estimate\. It waited, and closed on 2025-12-23 16:40 UTC, after BEA's first figure\./,
    );
    const wrong = { ...cancelled, kalshi: { ...cancelled.kalshi, settled_on: "3.7" } };
    expect(() => cancelledBlock({ ...inputs, cancelled: wrong })).toThrow(
      /3\.7% isn't what BEA had published/,
    );
    expect(() => cancelledBlock({ ...inputs, feed: { ...feed, rounds: [] } })).toThrow(
      /incomplete/,
    );
  });

  it("shows that one corrected index left the bonds as they were and paid pensioners the difference", () => {
    const block = correctionBlock(inputs);
    const [, bonds, pensions, ...rest] = rowsOf(block);
    expect(rest).toEqual([]);
    expect(bonds).toMatch(
      /The first figures stayed\.\*\* .* On \[2000-09-28\]\(.*\), the day the corrected index came out/,
    );
    expect(pensions).toMatch(
      /had been 2\.4% and was \[corrected to 2\.5%\]\(.*signed on 2000-12-21\. One-time payments to about 50 million people were \[announced\]\(.*\) on 2001-07-12/,
    );
    expect(block).toContain(
      "One of the three months was off by a tenth of a point: 164.7 in September instead of 164.8",
    );
    const { bonds: b, pensions: p, error } = correction;
    for (const url of [
      b.source_url,
      p.increase.source_url,
      p.law.source_url,
      p.payment.source_url,
      error.announced.source_url,
    ])
      expect(block).toContain(url);
    const adjusted = { ...correction, bonds: { ...b, quote: "Payments are adjusted." } };
    expect(() => correctionBlock({ ...inputs, correction: adjusted })).toThrow(/doesn't say/);
  });

  it("compares three real rules for a storm that is measured twice", () => {
    const block = payoutsBlock(inputs);
    const [, waited, quick, farms, ...rest] = rowsOf(block);
    expect(rest).toEqual([]);
    expect(waited).toMatch(
      /^\| \*\*Mexico's bond\*\* of \$100 million \|.*came 101 days after Hurricane Patricia, and the bond paid \$50 million by it\..*`Label\(REPORT\)` \|$/,
    );
    expect(quick).toMatch(
      /^\| \*\*Jamaica's bond\*\* of \$150 million \|.*That is 34 days after the landfall.*`FirstPrint` \|$/,
    );
    expect(farms).toMatch(
      /with \$960 million paid for the storms of 2024.*“Once counties are listed by RMA, they will not be removed even if later data indicates they did not meet the County Loss Trigger\.”.*In March 2025 it \[added 12 counties\]\(.*\) for Hurricane Helene of 2024/,
    );
    expect(block).toContain(`“${inputs.aid.quotes.paid.quote}”`);
    const lost = inputs.storms.filter((s) => s.label !== "REPORT");
    expect(() => payoutsBlock({ ...inputs, storms: lost })).toThrow(/needs both of its figures/);
  });

  it("shows what a storm bond would pay by each of the center's two figures", () => {
    const block = stormBlock(inputs);
    const [, bulletin, report] = rowsOf(block);
    expect(bulletin).toMatch(
      /^\| \[The bulletin that evening\]\(.*\) \| 2015-10-23 \| \*\*920 mb\*\* \| \$100 million \| `UPDATE` in \[/,
    );
    expect(report).toMatch(
      /^\| \[The center's final report\]\(.*\) \| 2016-02-01 \| \*\*932 mb\*\* \| \$50 million, and \*\*it did\*\* \| `REPORT` in \[/,
    );
    for (const q of [
      bond.terms.all,
      bond.terms.half,
      bond.terms.version,
      bond.terms.fallback,
      bond.paid.confirmed,
    ]) {
      expect(block).toContain(`“${q.quote}”`);
      expect(block).toContain(q.source_url);
    }
    expect(stormBlock({ ...inputs, live: undefined })).toMatch(
      /\*\*920 mb\*\* \| \$100 million \| — \|/,
    );
    expect(() => stormBlock({ ...inputs, bond: { ...bond, usd_millions_paid: 100 } })).toThrow(
      /didn't pay by the center's last figure/,
    );
    expect(() => stormBlock({ ...inputs, storms: storms.slice(0, 1) })).toThrow(
      /didn't pay by the center's last figure/,
    );
  });

  it("counts how often the final report changed a hurricane's pressure at landfall", () => {
    const block = landfallsBlock(inputs);
    const { storms: all, totals } = inputs.landfalls;
    expect(block).toMatch(
      /^\*\*19 of 25\*\* major hurricanes that came ashore from 2015 to 2025 have another pressure/,
    );
    expect(block).toContain("For 15 the final figure is higher");
    expect(block).toContain("for 4 it is lower. Half of the 25 differ by 1 mb or less.");
    const [, ...rows] = rowsOf(block);
    expect(rows).toHaveLength(9);
    expect(rows[0]).toMatch(
      /^\| Patricia, near Playa Cuixmala, Mexico \| 2015-10-23 \| \[920 mb\]\(.*\) \| \[932 mb\]\(.*\) \| \*\*\+12 mb\*\* \|$/,
    );
    expect(rows.at(-1)).toMatch(/^\| John, .* \| \*\*−3 mb\*\* \|$/);
    expect(all).toHaveLength(totals.compared);
    expect(block).toContain("why 4 more were left out (Joaquin, Matthew, Irma, Fiona)");
  });

  it("shows what a live contract divided before and after BEA moved its base year", () => {
    const block = revisionBlock(inputs);
    const rows = rowsOf(block);
    expect(rows).toHaveLength(4);
    expect(rows[1]).toMatch(
      /^\| until \[2023-10-02\]\(.*\) \| 127\.178 ÷ 109\.195 \| \$1\.165 \| both 2012 \|$/,
    );
    expect(rows[2]).toMatch(
      /^\| \*\*11 runs\*\* from \[2023-10-03\]\(.*\) \| 120\.551 ÷ 109\.195 \| \*\*\$1\.104\*\* \| \*\*2017 over 2012\*\* \|$/,
    );
    expect(rows[3]).toMatch(
      /^\| from \[2023-10-14\]\(.*\) \| 120\.551 ÷ 103\.422 \| \$1\.166 \| both 2017 \|$/,
    );
    expect(block).toContain(
      "In 6 of the 11 runs the price was already within 2% of the right target, and the contract still added 898,851 AMPL to holders' balances.",
    );
    for (const tx of [revision.proposal.created_tx, revision.proposal.executed_tx])
      expect(block).toContain(`https://etherscan.io/tx/${tx}`);
    expect(block).toContain(`[“${revision.bea.quote}”](${revision.bea.url})`);
    expect(() =>
      revisionBlock({ ...inputs, revision: { ...revision, runs: revision.runs.slice(5) } }),
    ).toThrow(/days around BEA's change/);
  });

  it("shows both readings of the disputed clause, each figure linked to its paragraph", () => {
    const block = courtBlock(inputs);
    const [argentina, courts] = block
      .split("\n")
      .filter((l) => /^\| (Argentina|The courts):/.test(l));
    expect(argentina).toContain(`[3.22%](${court.figures.target_argentina.url})`);
    expect(argentina).toMatch(/\| nothing \|$/);
    expect(courts).toContain(`[1.26%](${court.figures.target_courts.url})`);
    expect(courts).toContain(`[€1.33 billion](${court.figures.payment.url}), plus interest`);
    for (const j of court.judgments) expect(block).toContain(`[${j.citation}](${j.url})`);
    expect(() => courtBlock({ ...inputs, court: { ...court, judgments: [] } })).toThrow(
      /both judgments/,
    );
  });

  it("quotes the rules that money already follows, with their sources", () => {
    const block = rulesBlock(inputs);
    expect(block).toContain("$2.19 trillion");
    for (const quote of [
      treasury.regulation.revised,
      treasury.regulation.kept,
      markets.kalshi.rule,
      jobs.growth.rule,
      markets.polymarket.fallback_rule,
      indices.missing_month.quote,
    ]) {
      expect(block).toContain(`“${quote}”`);
    }
    for (const url of [
      treasury.regulation.source_url,
      markets.kalshi.source_url,
      markets.polymarket.page_url,
      indices.list.source_url,
      indices.missing_month.source_url,
    ]) {
      expect(block).toContain(url);
    }
    expect(block).toContain("67 of the 73 index names");
    expect(block).toMatch(
      /Kalshi, on 206 US GDP markets with 14,603,540 contracts.*`Label\(ADV\)`/,
    );
    expect(block).toMatch(/Kalshi, on 441 US jobs markets with 20,237,676 contracts.*`FirstPrint`/);
    expect(block).toMatch(
      /Polymarket, on 18 events on US growth with \$8,590,376 traded.*every rule leaves out later revisions.*`FirstPrint`/,
    );
    const { name, asset_code, asset_issuer, accounts, toml_url } = treasury.on_stellar;
    expect(block).toContain(
      `[${name}](https://stellar.expert/explorer/public/asset/${asset_code}-${asset_issuer})`,
    );
    expect(block).toContain(`[its issuer's file](${toml_url})`);
    expect(block).toContain(`${accounts} approved accounts`);
    expect(block).toContain(
      "“EUR - Excluding Tobacco-Non-revised Consumer Price Index” is one index, “EUR - Excluding Tobacco-Revised Consumer Price Index” is another",
    );
    expect(block).toContain("None of them use First Print.");
    expect(() => rulesBlock({ ...inputs, indices: { ...indices, both: [] } })).toThrow(
      /no revised and non-revised/,
    );
  });

  it("puts the statistics agency's advice to contract writers next to the policies that follow it", () => {
    const block = rulesBlock(inputs);
    const row = block.split("\n").find((l) => l.includes("producer price index"))!;
    expect(row).toContain("agreements “with a lifetime worth in the trillions of dollars”");
    expect(row).toContain(
      "“the latest version of the PPI data published as of the date specified”",
    );
    expect(row).toContain(guide.version);
    expect(row).toContain(guide.source_url);
    expect(row).toMatch(
      /\| `AsOf\(t\)` with a date\. Without one, `FirstPrint` or a later `Label` \|$/,
    );
    expect(block).toContain("read on 2026-12-24 in a web reader, because bls.gov refuses scripts");
    expect(() =>
      rulesBlock({ ...inputs, guide: { ...guide, size: "BLS gives no estimate." } }),
    ).toThrow(/doesn't say “with a lifetime worth/);
  });

  it("counts who builds for this on Stellar, and lists what Chainlink prices there", () => {
    const { builders, relief, feeds, retrieved_at } = inputs.demand;
    const block = buildersBlock(inputs);
    expect(block).toContain(`${builders.repositories.length} public repositories`);
    expect(block).toContain(
      `**${builders.accounts} accounts**, if accounts with the same project count as one. **${builders.active.accounts} of these**`,
    );
    expect(block).toContain("[“stellar prediction market”](https://github.com/search?q=");
    expect(block).toContain(
      `**${relief.accounts} accounts** have a repository for crop or weather insurance or for disaster aid on Stellar, ${relief.repositories.length} repositories in all`,
    );
    expect(block).toContain("[“soroban disaster”](https://github.com/search?q=");
    expect(block).toContain(feeds.launch.date);
    expect(block).toContain("| Commodity (gold) | XAUM reference rate |");
    for (const { feed: name } of feeds.listed) expect(block).toContain(name);
    expect(block).toContain(retrieved_at.slice(0, 10));
  });

  it("counts the feed's revisions apart from its new quarters", () => {
    const block = feedBlock(inputs);
    expect(block).toContain(
      "**14 times** since 2025-08-23. 5 times BEA had published a new quarter. **9 times",
    );
    expect(block).toMatch(
      /\| 19 \| 3\.4% \| 2026-10-29 12:33 UTC \| \*\*NO\*\* \| Q3 2026, advance estimate \|\n\| 20 \| 4\.3% \| 2026-11-25 13:32 UTC \| \*\*YES\*\* \| Q3 2026, second estimate \|/,
    );
    expect(() =>
      feedBlock({ ...inputs, feed: { ...feed, rounds: feed.rounds.slice(0, 19) } }),
    ).toThrow(/two answers/);
  });
});
