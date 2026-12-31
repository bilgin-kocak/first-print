import { describe, expect, it } from "vitest";
import {
  type DemandSources,
  type Repository,
  isStellarMarket,
  isStellarRelief,
  toStellarDemand,
} from "./stellar-demand";

const repository = (full_name: string, more: Partial<Repository> = {}): Repository => ({
  full_name,
  name: full_name.split("/")[1]!,
  description: `${full_name} is a prediction market on Stellar`,
  topics: [],
  fork: false,
  pushed_at: "2026-11-30T23:59:59Z",
  ...more,
});
const row = (...cells: string[]) =>
  `<tr>${cells.map((c) => `<td class="x"><p>${c}</p></td>`).join("")}</tr>`;
const FEEDS = [row("XLM / USD", "Crypto", "0.5"), row("XAUM reference rate", "Commodity (gold)")];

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
  searches: {
    markets: [
      {
        url: "search 1",
        items: [
          repository("b/market"),
          repository("A/app", { pushed_at: "2026-12-01T00:00:00Z" }),
          repository("a/contracts"),
          repository("jbeloved700/soroban-playground"),
        ],
      },
      {
        url: "search 2",
        items: [
          repository("b/market"),
          repository("c/Market"),
          repository("d/web", { description: "b/market is a prediction market on Stellar" }),
        ],
      },
    ],
    relief: [
      {
        url: "search 3",
        items: [
          repository("e/crops", { description: "Crop insurance on Soroban" }),
          repository("f/stellar-disaster-aid", { description: null }),
          repository("g/stellar-disaster-aid-main", { description: "Aid" }),
          repository("h/health", { description: "Health insurance on Stellar" }),
        ],
      },
    ],
  },
  guide: {
    url: "guide",
    html: `<time dateTime="2026-10-19T00:00:00.000Z"></time><p>Data Feeds on Stellar mainnet cover two assets at the time of writing, all priced against USD (feeds change). The list has each.</p>
<table><tr><td>Solution</td></tr></table><table><thead>${row("Feed", "Asset class", "Threshold")}</thead><tbody>${FEEDS.join("")}</tbody></table>`,
  },
  launch: {
    url: "launch",
    html: `<time dateTime="2026-10-14T00:00:00.000Z"></time><p>News. With Chainlink’s Data Feeds now live on Stellar, developers can launch lending markets, prediction markets, and more. The rest.</p>`,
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

  it("counts the accounts with a prediction market, and a project in several accounts once", () => {
    expect(demand().builders).toEqual({
      source_urls: ["search 1", "search 2"],
      accounts: 2,
      active: { since: "2026-12-01", accounts: 1 },
      repositories: ["A/app", "a/contracts", "b/market", "c/Market", "d/web"],
    });
    const none = [{ url: "search", items: [] }];
    expect(() => demand({ searches: { ...sources.searches, markets: none } })).toThrow(
      /search found nothing on Stellar/,
    );
  });

  it("counts the accounts with weather insurance or disaster aid the same way", () => {
    expect(demand().relief).toEqual({
      source_urls: ["search 3"],
      accounts: 2,
      active: { since: "2026-12-01", accounts: 0 },
      repositories: ["e/crops", "f/stellar-disaster-aid", "g/stellar-disaster-aid-main"],
    });
  });

  it("lists Chainlink's feeds, and refuses a list that has something else than prices", () => {
    expect(demand().feeds).toEqual({
      source_url: "guide",
      date: "2026-10-19",
      quote:
        "Data Feeds on Stellar mainnet cover two assets at the time of writing, all priced against USD (feeds change).",
      listed: [
        { feed: "XLM / USD", kind: "Crypto" },
        { feed: "XAUM reference rate", kind: "Commodity (gold)" },
      ],
      launch: {
        source_url: "launch",
        date: "2026-10-14",
        quote:
          "With Chainlink’s Data Feeds now live on Stellar, developers can launch lending markets, prediction markets, and more.",
      },
    });
    const guide = (from: string, to: string) => ({
      guide: { url: "guide", html: sources.guide.html.replace(from, to) },
    });
    expect(() => demand(guide(FEEDS[1]!, row("US CPI", "Economic data")))).toThrow(
      /US CPI on guide is a feed of another kind/,
    );
    expect(() => demand(guide(FEEDS[1]!, ""))).toThrow(/lists 1 feeds and says "Data Feeds/);
    expect(() => demand(guide("Asset class", "Class"))).toThrow(/one list of feeds/);
    const launch = {
      url: "launch",
      html: sources.launch.html.replace("prediction markets", "swaps"),
    };
    expect(() => demand({ launch })).toThrow(/names other uses/);
  });
});

describe("isStellarMarket", () => {
  it("goes by the repository's name, description and topics", () => {
    expect(isStellarMarket(repository("a/b"))).toBe(true);
    const silent = { description: null };
    expect(isStellarMarket(repository("a/soroban_prediction-market", silent))).toBe(true);
    const topics = ["stellar", "prediction-markets"];
    expect(isStellarMarket(repository("a/b", { ...silent, topics }))).toBe(true);
  });

  it("leaves out forks, other chains and other uses", () => {
    expect(isStellarMarket(repository("a/b", { fork: true }))).toBe(false);
    expect(isStellarMarket(repository("a/b", { description: null }))).toBe(false);
    for (const description of [
      "A prediction market on Solana",
      "Predicts the market price of Stellar",
      "A market on Stellar",
    ])
      expect(isStellarMarket(repository("a/b", { description }))).toBe(false);
  });
});

describe("isStellarRelief", () => {
  const says = (description: string, more: Partial<Repository> = {}) =>
    isStellarRelief(repository("a/b", { description, ...more }));

  it("knows insurance against the weather and for crops, and aid after disasters", () => {
    for (const description of [
      "Parametric crop insurance on Soroban",
      "Weather microinsurance on Stellar",
      "Pays farmers by itself. Insurance on Stellar.",
      "Humanitarian aid on Stellar",
      "A public disaster relief fund on Stellar",
      "Disaster payments on Stellar",
    ])
      expect(says(description), description).toBe(true);
    expect(says("Pays when it rains", { topics: ["stellar", "crop", "insurance"] })).toBe(true);
  });

  it("leaves out other insurance, other chains, forks, and what says every word", () => {
    for (const description of [
      "Health insurance on Stellar",
      "Insurance for Stellar anchors",
      "Crop insurance on Solana",
      "Weather data on Stellar",
      "Finds disasters in satellite images, for Stellar",
      `The whole film: ${"a stellar disaster for the relief fund. ".repeat(40)}`,
    ])
      expect(says(description), description.slice(0, 60)).toBe(false);
    expect(says("Crop insurance on Stellar", { fork: true })).toBe(false);
    expect(
      isStellarRelief(
        repository("arcVaishali/stellar-vision", { description: "Disaster relief and aid" }),
      ),
    ).toBe(false);
  });
});
