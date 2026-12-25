import { describe, expect, it } from "vitest";
import { type DemandSources, toStellarDemand } from "./stellar-demand";

const sources: DemandSources = {
  post: {
    url: "post",
    html: `<time dateTime="2025-08-29T00:00:00.000Z" class="x"></time><p>Having this data onchain also makes real-world data available for DeFi.</p>
<p>Cointelegraph notes broader benefits:</p><p><em>“These include automated trading strategies, real-time prediction markets for macroeconomic developments and more. Stablecoins, tokenized government bonds, and others also stand to benefit from onchain government economic data.”</em></p>`,
  },
  report: {
    url: "report",
    sha256: "ab",
    text: `Q3 2026 QUARTERLY REPORT Real-World Assets At quarter close, active strategies were the largest asset class at $1.34 billion across 6 instruments, followed by US Treasury debt at $1.12 billion across 16.
Private credit stood at $548 million, while corporate credit held $538 million across 7 instruments and non-
US government debt held $319 million across 6. Real estate accounted for $139 million.`,
  },
};
const demand = (more: Partial<DemandSources> = {}) =>
  toStellarDemand({ ...sources, ...more }, "2026-12-25T09:00:00Z");
const report = (from: string, to: string) => ({
  report: { ...sources.report, text: sources.report.text.replace(from, to) },
});

describe("toStellarDemand", () => {
  it("quotes the uses and reads the amounts out of their sentences", () => {
    const d = demand();
    expect(d.postings).toMatchObject({
      source_url: "post",
      date: "2025-08-29",
      available: "Having this data onchain also makes real-world data available for DeFi.",
    });
    expect(d.postings.uses).toBe(
      "These include automated trading strategies, real-time prediction markets for macroeconomic developments and more.",
    );
    expect(d.postings.also).toMatch(
      /^Stablecoins, tokenized government bonds, .* economic data\.$/,
    );
    expect(d.debt).toMatchObject({
      sha256: "ab",
      quarter: "Q3 2026",
      us: { usd_millions: 1120 },
      other: { usd_millions: 319 },
    });
    expect(d.debt.other.quote).toMatch(
      /^Private credit .* non-US government debt held \$319 million across 6\.$/,
    );
  });

  it("refuses sources that don't say it", () => {
    expect(() => demand({ post: { url: "post", html: "<p>Nothing.</p>" } })).toThrow(
      /post has no date/,
    );
    expect(() =>
      demand({
        post: { url: "post", html: sources.post.html.replace("prediction markets", "weather") },
      }),
    ).toThrow(/names other uses/);
    expect(() =>
      demand({ post: { url: "post", html: sources.post.html.replace("Having this", "This") } }),
    ).toThrow(/one sentence/);
    expect(() => demand(report("Q3 2026 QUARTERLY", "ANNUAL"))).toThrow(/which quarter/);
    expect(() => demand(report("US Treasury debt at $1.12 billion", "US Treasury debt"))).toThrow(
      /doesn't read as expected/,
    );
    expect(() => demand(report("held $319 million", "held little"))).toThrow(
      /doesn't read as expected/,
    );
  });
});
