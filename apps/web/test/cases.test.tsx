import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import bond from "../../../fixtures/cases/mexico-storm-bond-2015.json";
import demand from "../../../fixtures/markets/stellar-demand.json";
import { Cases } from "../src/components/Cases";
import { Evidence } from "../src/components/Evidence";
import { Pensions } from "../src/components/Pensions";
import { Revision } from "../src/components/Revision";
import { Rules } from "../src/components/Rules";
import { REPO_URL } from "../src/config";
import { DEPLOYMENTS, PATRICIA, stormDoc } from "../src/data";
import { deploymentOf } from "./builders";

afterEach(cleanup);

const card = (who: string) => screen.getByRole("listitem", { name: who });
const WHO = [
  "Storm insurance and aid",
  "Bonds linked to growth or inflation",
  "Prediction markets",
] as const;
const [STORMS, LINKED, MARKETS] = WHO;

describe("Cases", () => {
  it("shows one real case for each kind of contract: two figures, and what each meant for the money", () => {
    render(<Cases deployments={DEPLOYMENTS} />);
    expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual([
      ...WHO,
      "On Stellar",
    ]);
    expect(
      WHO.map((who) =>
        [...card(who).querySelectorAll(".case-sides > div")].map((side) => side.textContent),
      ),
    ).toEqual([
      [
        "Bulletin, Oct\u00a023,\u00a02015920 mbWould be $100 million",
        "Final report, Feb\u00a01,\u00a02016932 mbPaid $50 million",
      ],
      [
        "Target as Argentina read it3.22%Nothing owed",
        "Target as the courts read it1.26%€1.33 billion owed",
      ],
      ["Kalshi, Nov 24, 20253.8%Settled NO", "BEA, Dec 23, 20254.3%Would be YES"],
    ]);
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
    render(
      <>
        <Cases deployments={DEPLOYMENTS} />
        <Evidence deployments={DEPLOYMENTS} />
        <Rules />
        <Revision />
      </>,
    );
    const links = (who: string) =>
      within(card(who))
        .getAllByRole("link")
        .map((a) => a.getAttribute("href"));
    expect(links(MARKETS)).toEqual(["#evidence"]);
    expect(links(LINKED)).toEqual(["#note", "#court", "#rules"]);
    expect(links(STORMS)).toEqual([
      "more.html#aid",
      "more.html#ask=NHC_LANDFALL_MB/2015220",
      bond.terms.version.source_url,
      bond.paid.confirmed.source_url,
    ]);
    for (const id of ["evidence", "court", "rules", "revision"])
      expect(document.getElementById(id)).toBeTruthy();
  });

  it("tells how a correction was paid to pensioners, and what does that by itself", () => {
    render(<Pensions />);
    const story = document.getElementById("pensions")!;
    expect(within(story).getByRole("heading").textContent).toBe(
      "In 2001 the US paid pensioners the difference",
    );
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
    const { postings, builders, relief, feeds } = demand;
    for (const words of quoted)
      expect(`${postings.uses} ${postings.also} ${feeds.quote}`).toContain(words);
    expect(text).toContain(
      `${relief.accounts}GitHub accounts have a repository for crop or weather insurance or for disaster aid on Stellar${builders.accounts}have one for a prediction market.`,
    );
    expect(feeds.quote).toContain("all priced against USD");
    expect(text).toContain("$1.4 billionof government debt had tokens there at the end of Q3 2026");
    expect(
      within(group)
        .getAllByRole("link")
        .map((a) => a.getAttribute("href")),
    ).toEqual([
      demand.postings.source_url,
      expect.stringMatching(/EVIDENCE\.md#who-builds-markets-on-stellar/),
      demand.feeds.source_url,
      demand.debt.source_url,
    ]);
  });

  it("doesn't send anyone to an oracle that never heard of the storm", () => {
    render(<Cases deployments={[deploymentOf()]} />);
    expect(within(card(STORMS)).queryByRole("link", { name: "Ask the oracle" })).toBeNull();
  });

  it("says what our own notes paid only when they did", () => {
    render(<Cases deployments={DEPLOYMENTS} />);
    expect(card(LINKED).textContent).toContain("two notes with the same terms paid 44 and 53 XLM");
    cleanup();
    render(<Cases deployments={[]} />);
    expect(card(LINKED).textContent).toContain(
      "On First Print: paying on the first print is the rule the US Treasury wrote",
    );
    expect(card(LINKED).textContent).not.toContain("XLM");
  });
});
