import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import bond from "../../../fixtures/cases/mexico-storm-bond-2015.json";
import demand from "../../../fixtures/markets/stellar-demand.json";
import tips from "../../../fixtures/rules/us-tips.json";
import { Cases } from "../src/components/Cases";
import { REPO_URL } from "../src/config";
import { DEPLOYMENTS, PATRICIA, stormDoc } from "../src/data";
import { deploymentOf } from "./builders";

afterEach(cleanup);

const card = (who: string) => screen.getByRole("listitem", { name: who });
const WHO = ["Prediction markets", "Bonds linked to growth or inflation", "Storm insurance"];

describe("Cases", () => {
  it("shows one real case for each kind of contract: two figures, and what each meant for the money", () => {
    render(<Cases deployments={DEPLOYMENTS} />);
    expect(
      WHO.map((who) =>
        [...card(who).querySelectorAll(".case-sides > div")].map((side) => side.textContent),
      ),
    ).toEqual([
      ["Kalshi, Nov 24, 20253.8%Settled NO", "BEA, Dec 23, 20254.3%Would be YES"],
      [
        "Target as Argentina read it3.22%Nothing owed",
        "Target as the courts read it1.26%€1.33 billion owed",
      ],
      [
        "Bulletin, Oct\u00a023,\u00a02015920 mbWould be $100 million",
        "Final report, Feb\u00a04,\u00a02016932 mbPaid $50 million",
      ],
    ]);
    expect(screen.getByText(/None of them used First Print\./)).toBeTruthy();
  });

  it("pays the storm bond by its own limits", () => {
    const bulletin = stormDoc(PATRICIA, "UPDATE");
    const report = stormDoc(PATRICIA, "REPORT");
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
    expect(links("Prediction markets")).toEqual(["#evidence"]);
    expect(links("Bonds linked to growth or inflation")).toEqual(["#note", "#court", "#rules"]);
    expect(links("Storm insurance")).toEqual([
      "#ask=NHC_LANDFALL_MB/2015220",
      bond.terms.version.source_url,
      bond.paid.confirmed.source_url,
    ]);
    for (const id of ["evidence", "court", "rules", "revision", "pensions"])
      expect(document.getElementById(id)).toBeTruthy();
  });

  it("tells how a correction was paid to pensioners, and what does that by itself", () => {
    render(<Cases deployments={DEPLOYMENTS} />);
    const story = document.getElementById("pensions")!;
    expect(story.textContent).toContain("About 50 million people, after an act of Congress");
    expect(story.textContent).toMatch(
      /Pensions had risen by 2\.4%, and with the corrected index it would have been 2\.5%\./,
    );
    expect(
      within(story)
        .getAllByRole("link", { hidden: true })
        .map((a) => a.getAttribute("href")),
    ).toEqual([
      "#swap",
      `${REPO_URL}/blob/main/docs/EVIDENCE.md#in-2000-one-correction-had-two-answers`,
    ]);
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
    render(<Cases deployments={[deploymentOf()]} />);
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
