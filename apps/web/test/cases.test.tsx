import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import bond from "../../../fixtures/cases/mexico-storm-bond-2015.json";
import demand from "../../../fixtures/markets/stellar-demand.json";
import tips from "../../../fixtures/rules/us-tips.json";
import { Cases } from "../src/components/Cases";
import { REPO_URL } from "../src/config";
import { DEPLOYMENTS, STORM_DOCS } from "../src/data";

afterEach(cleanup);

const card = (who: string) => screen.getByRole("listitem", { name: who });
const WHO = [
  "Pensions and savings bonds",
  "Prediction markets",
  "Contracts that follow an index",
  "Storm insurance",
  "Bonds linked to growth or inflation",
];

describe("Cases", () => {
  it("shows one real case for each kind of contract: two figures, and what each meant for the money", () => {
    render(<Cases deployments={DEPLOYMENTS} />);
    expect(
      WHO.map((who) =>
        [...card(who).querySelectorAll(".case-sides > div")].map((side) => side.textContent),
      ),
    ).toEqual([
      [
        "Price index as published2.4%Paid first",
        "Corrected, Dec\u00a021,\u00a020002.5%Paid after a law",
      ],
      ["Kalshi, Nov 24, 20253.8%Settled NO", "BEA, Dec 23, 20254.3%Would be YES"],
      ["New index, old base$1.104Wrong for 11 days", "Both on one scale$1.166Fixed by a vote"],
      [
        "Bulletin, Oct\u00a023,\u00a02015920 mbWould be $100 million",
        "Final report, Feb\u00a04,\u00a02016932 mbPaid $50 million",
      ],
      [
        "Target as Argentina read it3.22%Nothing owed",
        "Target as the courts read it1.26%€1.33 billion owed",
      ],
    ]);
    expect(screen.getByText(/None of them used First Print\./)).toBeTruthy();
  });

  it("pays the storm bond by its own limits", () => {
    const [bulletin, report] = STORM_DOCS;
    expect(Number(bulletin!.value)).toBeLessThanOrEqual(bond.all_up_to_mb);
    expect(Number(report!.value)).toBeGreaterThan(bond.all_up_to_mb);
    expect(Number(report!.value)).toBeLessThanOrEqual(bond.half_up_to_mb);
    expect(bond.usd_millions_paid).toBe(bond.usd_millions / 2);
  });

  it("links every case to its story, and the storm to the oracle", () => {
    render(<Cases deployments={DEPLOYMENTS} />);
    const links = (who: string) =>
      within(card(who))
        .getAllByRole("link")
        .map((a) => a.getAttribute("href"));
    expect(links("Pensions and savings bonds")).toEqual([
      "#swap",
      `${REPO_URL}/blob/main/docs/EVIDENCE.md#in-2000-one-correction-had-two-answers`,
    ]);
    expect(links("Prediction markets")).toEqual(["#evidence"]);
    expect(links("Bonds linked to growth or inflation")).toEqual(["#note", "#court", "#rules"]);
    expect(links("Storm insurance")).toEqual([
      "#ask=NHC_LANDFALL_MB/2015220",
      bond.terms.version.source_url,
      bond.paid.confirmed.source_url,
    ]);
    expect(links("Contracts that follow an index")).toEqual(["#revision"]);
    for (const id of ["by-hand", "evidence", "court", "rules", "revision"])
      expect(document.getElementById(id)).toBeTruthy();
  });

  it("puts each of the three rules next to who writes it by hand, and how much depends on it", () => {
    render(<Cases deployments={DEPLOYMENTS} />);
    const group = screen.getByRole("group", { name: "People write the same rules by hand" });
    expect([...group.children].slice(1).map((c) => c.textContent)).toEqual([
      "$2.19 trillionof US inflation-protected bonds keep the figure they first used, even if it is revised.FirstPrint",
      "14.6 millioncontracts on Kalshi’s US growth markets pay on the advance estimate.Label(ADV)",
      "98.8%of everything traded on Kalshi, from sports to crypto, pays on what stood when the contract ended.AsOf(date)",
    ]);
    expect(within(group).getByRole("link").getAttribute("href")).toBe("#rules");
  });

  it("says what is on Stellar already, in words its sources use", () => {
    render(<Cases deployments={DEPLOYMENTS} />);
    const group = screen.getByRole("group", { name: "On Stellar" });
    const text = group.textContent;
    const quoted = [...text.matchAll(/“([^”]+)”/g)].map((m) => m[1]!);
    expect(quoted).toHaveLength(3);
    const { postings, builders, feeds } = demand;
    for (const words of quoted)
      expect(`${postings.uses} ${postings.also} ${feeds.quote}`).toContain(words);
    expect(text).toContain(
      `${builders.accounts}GitHub accounts publish a prediction market for Stellar.`,
    );
    expect(feeds.quote).toContain("all priced against USD");
    expect(text).toContain("$1.4 billionof government debt had tokens there at the end of Q3 2026");
    expect(text).toContain("285accounts are approved to hold the WisdomTree TIPS Digital Fund");
    expect(
      within(group)
        .getAllByRole("link")
        .map((a) => a.getAttribute("href")),
    ).toEqual([
      demand.postings.source_url,
      expect.stringMatching(/EVIDENCE\.md#who-builds-markets-on-stellar/),
      demand.feeds.source_url,
      demand.debt.source_url,
      `https://stellar.expert/explorer/public/asset/TIPS-${tips.on_stellar.asset_issuer}`,
    ]);
  });

  it("doesn't send anyone to an oracle that never heard of the storm", () => {
    render(<Cases deployments={DEPLOYMENTS.filter((d) => d.kind === "demo")} />);
    expect(
      within(card("Storm insurance")).queryByRole("link", { name: "Ask the oracle" }),
    ).toBeNull();
  });

  it("says what our own notes paid only when they did", () => {
    render(<Cases deployments={DEPLOYMENTS} />);
    expect(card("Bonds linked to growth or inflation").textContent).toContain(
      "two notes with the same terms paid 44 and 53 XLM",
    );
    cleanup();
    render(<Cases deployments={[]} />);
    expect(card("Bonds linked to growth or inflation").textContent).toContain(
      "On First Print: paying on the first print is the rule the US Treasury wrote",
    );
    expect(card("Bonds linked to growth or inflation").textContent).not.toContain("XLM");
  });
});
