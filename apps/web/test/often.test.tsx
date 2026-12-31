import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Often } from "../src/components/Often";
import { live } from "./live";
import { growth, jobs, published, told } from "../src/revised-answers";

afterEach(cleanup);

const plain = (n: string) => n;

describe("Often", () => {
  it("leads with how often a close answer changed, and says what was compared", () => {
    render(<Often />);
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe(
      "When it’s close, half of the paid answers change",
    );
    const text = document.body.textContent;
    expect(text).toContain("Kalshi pays on the first figure, as its rules say.");
    expect(text).toContain("After 30 of 44 jobs reports, a paid answer changed");
    expect(text).toContain(
      "12% of the answers changed. Where the first jobs figure came within 25,000 of the line, 27 of 54 did.",
    );
    expect(text).toContain(
      "For 74 of the 601 questions, at least one of the next two estimates gives the other answer. 5.9 million contracts were traded on those.",
    );
  });

  it("lets the visitor pick a report and a line, and marks how close it was", () => {
    render(<Often deployment={live} />);
    const here = () => document.querySelector(".near-bars .is-here")!.textContent;
    const said = () => document.querySelector(".near-first")!.textContent;
    expect(screen.getByRole("heading", { level: 3, name: /June 2025 above 100,000/ })).toBeTruthy();
    expect(here()).toBe("25,000 to 50,000 away (this question)33% 18 of 54");
    expect(said()).toBe(
      "The first figure was +147K, so Kalshi paid YES. The line was 47,000 jobs away. Jobs figures are attested-only.",
    );
    fireEvent.click(screen.getByRole("button", { name: "150,000" }));
    expect(here()).toBe("Within 25,000 of the line (this question)50% 27 of 54");
    expect(said()).toContain("so Kalshi paid NO");

    fireEvent.click(screen.getByRole("button", { name: "GDP, Q1 2026" }));
    expect(screen.getByRole("heading", { level: 3, name: /GDP growth above 2\.0%/ })).toBeTruthy();
    expect(said()).toBe(
      "The first figure was 2.0%, so Kalshi paid NO. It stood right on the line.",
    );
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
