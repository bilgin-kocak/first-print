import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Often } from "../src/components/Often";
import { growth, jobs, published, told } from "../src/revised-answers";

afterEach(cleanup);

const plain = (n: string) => n;

describe("Often", () => {
  it("leads with the count and says what was compared", () => {
    render(<Often />);
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe(
      "After 30 of 44 jobs reports, a revision changed an answer that was already paid",
    );
    const text = document.body.textContent;
    expect(text).toContain(
      "For 74 of the 601 (12%), at least one of them gives the other answer. 5.9 million contracts were traded on those.",
    );
    expect(text).toContain("Kalshi pays on the first figure, as its rules say.");
    expect(text).toContain("A contract that settles by itself needs the version on chain.");
  });

  it("draws a column for each report that a later estimate followed, and colours the ones with a changed answer", () => {
    render(<Often />);
    for (const [name, { followed, changed }] of [
      ["Jobs added in a month", jobs],
      ["GDP growth in a quarter", growth],
    ] as const) {
      const chart = screen.getByRole("figure", { name });
      expect(chart.querySelectorAll(".often-column")).toHaveLength(followed.reports);
      expect(chart.querySelectorAll(".often-column.is-changed")).toHaveLength(changed.reports);
    }
  });

  it("tells what happened to the chosen report, and moves with the slider", () => {
    render(<Often />);
    const chart = screen.getByRole("figure", { name: "Jobs added in a month" });
    expect(chart.textContent).toContain(
      "June 2025 Kalshi paid on 147,000. The next two estimates were 14,000 and −13,000. 2 of 7 answers changed: it had paid YES on “above 0” and “above 100,000”.",
    );
    const slider = within(chart).getByRole("slider");
    expect(slider.getAttribute("aria-valuetext")).toMatch(/^June 2025\. Kalshi paid on 147,000\./);
    fireEvent.change(slider, { target: { value: "0" } });
    expect(chart.querySelector(".often-told strong")!.textContent).toBe("March 2023");
    expect(chart.querySelectorAll(".is-picked")).toHaveLength(1);
  });

  it("says when every answer stood, when both sides changed, and when no official figure was out yet", () => {
    const report = {
      period: "2025-Q3",
      paid: { on: "2025-11-24", figure: "3.8", official: false },
      later: [["2025-12-23", "4.3"]] as Array<[string, string]>,
      questions: [
        ["4.0", "no", "1"],
        ["1.0", "yes", "1"],
      ] as Array<[string, string, string]>,
      changed: ["4.0"],
    };
    expect(told(plain, report)).toEqual({
      figures: "Kalshi paid on 3.8, before any official figure was out. The next estimate was 4.3.",
      answers: "1 of 2 answers changed: it had paid NO on “above 4.0”.",
    });
    expect(told(plain, { ...report, changed: ["4.0", "1.0"] }).answers).toBe(
      "2 of 2 answers changed: it had paid YES on “above 1.0”, and NO on “above 4.0”.",
    );
    expect(told(plain, { ...report, changed: [] }).answers).toBe("All 2 answers stood.");
  });

  it("links every row and both sources", () => {
    render(<Often />);
    const links = screen.getAllByRole("link").map((a) => a.getAttribute("href"));
    expect(links).toContain(
      "https://github.com/bilgin-kocak/first-print/blob/main/fixtures/markets/revised-answers.json",
    );
    expect(links).toContain(jobs.questions_url);
    expect(links).toContain("https://alfred.stlouisfed.org/series?seid=PAYEMS");
  });
});

describe("published", () => {
  it.each([
    [20262, "ADV", "1.5% on 2026-07-30"],
    [20262, "SECOND", "1.5% on 2026-08-26"],
    [20262, "THIRD", "2.2% on 2026-09-30"],
    // BEA cancelled its first estimate, so nobody can count the others.
    [20253, "SECOND", undefined],
    [20301, "ADV", undefined],
  ])("knows what BEA published for %i %s", (period, label, said) => {
    const out = published(period, label);
    expect(out && `${out.figure}% on ${out.on}`).toBe(said);
  });
});
