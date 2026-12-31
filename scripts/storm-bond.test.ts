import { describe, expect, it } from "vitest";
import { type StormBondSources, toQuickBond, toStormBond } from "./storm-bond";

const page = (url: string, day: string, ...sentences: string[]) => ({
  url,
  html: `<script>{"datePublished":"${day}T11:34:27+00:00"}</script><p>MultiCat Mexico Ltd. (Series 2012-1) Class C notes.</p>${sentences.map((s) => `<p>${s}</p>`).join("")}`,
});
const all =
  "The parametric trigger for the $100m of notes states that if a storm travels into the zone with a minimum central pressure of less than or equal to 920mb, then the $100m tranche would be a total loss.";
const half =
  "A storm with pressure greater than 920mb, but less than or equal to 932mb would cause a 50% loss of principal to the tranche, so $50m.";
const version =
  "The cat bond calculation agreement specifies that the final assessment will be based on the post event tropical cyclone reports.";
const due =
  "Sources said this morning that AIR&#8217;s report says that an event payment of $50m is due on the $100m tranche.";
const fallback =
  "Apparently there was a time limit on this, after which the original data would have been the fall back.";
const size =
  "In addition, the outstanding catastrophe bond market size has managed to exceeded $70 billion for the first time.";
const received =
  "In 2015, when Mexico was hit by Hurricane Patricia, the second-\nmost intense on record, it received a US$50 million payout.";
const sources: StormBondSources = {
  after: page("after", "2015-10-24", all, half, version),
  outcome: page("outcome", "2016-02-09", due, fallback),
  market: page("market", "2026-12-17", size),
  report: {
    url: "report",
    sha256: "ab",
    text: "HURRICANE PATRICIA (EP202015) Operationally, Patricia was assessed to have a landfall pressure of 920 mb, but a post-\nanalysis suggests it\nhad weakened more rapidly 3 A footnote.",
  },
  worldBank: { url: "bank", sha256: "cd", text: `Costs. ${received} Mexico` },
};

describe("toStormBond", () => {
  it("reads the steps of the bond, what it paid and which figure its terms named", () => {
    const b = toStormBond(sources, "2026-12-24T00:00:00Z");
    expect(b).toMatchObject({
      storm: "EP202015",
      usd_millions: 100,
      all_up_to_mb: 920,
      half_up_to_mb: 932,
      usd_millions_paid: 50,
      market: { usd_billions: 70, date: "2026-12-17" },
    });
    expect(b.terms.version).toEqual({ source_url: "after", date: "2015-10-24", quote: version });
    expect(b.terms.fallback.quote).toBe(fallback);
    expect(b.paid.calculated.quote).toContain("AIR’s report");
    expect(b.paid.confirmed).toEqual({
      source_url: "bank",
      sha256: "cd",
      quote: received.replace("\n", ""),
    });
    expect(b.center.quote).toBe(
      "Operationally, Patricia was assessed to have a landfall pressure of 920 mb, but a post-analysis suggests it had weakened more rapidly",
    );
  });

  it("refuses sources that say something else", () => {
    const with_ = (o: Partial<StormBondSources>) => () => toStormBond({ ...sources, ...o }, "");
    expect(with_({ after: page("after", "2015-10-24", all, version) })).toThrow(/one sentence/);
    expect(
      with_({ after: page("after", "2015-10-24", all, half.replace("920mb", "925mb"), version) }),
    ).toThrow(/don't fit together/);
    expect(
      with_({
        after: page(
          "after",
          "2015-10-24",
          all.replace("total loss", "partial loss"),
          half,
          version,
        ),
      }),
    ).toThrow(/doesn't read as expected/);
    expect(
      with_({ worldBank: { ...sources.worldBank, text: received.replace("US$50", "US$100") } }),
    ).toThrow(/World Bank 100/);
    expect(with_({ report: { ...sources.report, text: "Withdrawn." } })).toThrow(
      /how its first figure changed/,
    );
    const unnumbered = sources.report.text.replace("(EP202015)", "");
    expect(with_({ report: { ...sources.report, text: unnumbered } })).toThrow(/doesn't number/);
    expect(with_({ outcome: { url: "outcome", html: `<p>${due}</p>` } })).toThrow(/has no date/);
    expect(
      with_({
        outcome: { ...sources.outcome, html: sources.outcome.html.replace("Class C", "Class A") },
      }),
    ).toThrow(/isn't about/);
  });
});

describe("toQuickBond", () => {
  const hit =
    "Category 5 hurricane Melissa hit Jamaica on October 28, 2025, triggering a full payout of $150 million.";
  const received =
    "Jamaica received the funds on December 1, 2025 and the bond was fully redeemed.";
  const trigger = "Parametric CAT-in-a-grid, based on central pressure";
  const study = (...sentences: string[]) => ({
    url: "study",
    sha256: "ef",
    text: `Trigger Type ${trigger} Payout Structure. ${sentences.join(" ")} Cat Bond`,
  });

  it("reads when Jamaica was paid, and how long after the storm", () => {
    expect(toQuickBond(study(hit, received), "2026-12-31T00:00:00Z")).toEqual({
      retrieved_at: "2026-12-31T00:00:00Z",
      usd_millions: 150,
      landfall: "2025-10-28",
      paid: "2025-12-01",
      days: 34,
      quotes: {
        landfall: { source_url: "study", sha256: "ef", quote: hit },
        paid: { source_url: "study", sha256: "ef", quote: received },
        trigger: { source_url: "study", sha256: "ef", quote: trigger },
      },
    });
  });

  it.each([
    ["no payment", study(hit), /one sentence/],
    ["part of the money", study(hit.replace("full", "partial"), received), /doesn't read/],
    ["a day that doesn't exist", study(hit.replace("28", "32"), received), /isn't a date/],
    ["another trigger", { ...study(hit, received), text: `${hit} ${received} Cat` }, /pays on/],
  ])("refuses a study with %s", (_, paper, reason) => {
    expect(() => toQuickBond(paper, "")).toThrow(reason);
  });
});
