import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { ExtractResult, GdpExtraction } from "@first-print/core/extract";
import { checkReleasePages } from "./release-pages";

const root = resolve(__dirname, "..");

describe("checkReleasePages", () => {
  it("reports every page it can't compare with a PDF", () => {
    const { pages, problems } = checkReleasePages(root, new Map());
    expect(pages).toBe(16);
    expect(problems).toHaveLength(16);
    expect(problems[0]).toBe("gdp1q25-adv.html: gdp1q25-adv.pdf has no extraction to compare with");
  });

  it("names the figure and the field that differ", () => {
    const release = {
      label: "ADV",
      period: 20251,
      releasedAt: 1746016200,
      beaRelease: "BEA 25\u201315",
    };
    const figure = (value: bigint): ExtractResult => ({
      ok: true,
      extraction: { ...release, value } as GdpExtraction,
    });
    const first = (growth: ExtractResult, prices: ExtractResult) =>
      checkReleasePages(root, new Map([["gdp1q25-adv.pdf", { growth, prices }]])).problems[0];
    expect(first(figure(3n), figure(36n))).toBe(
      "gdp1q25-adv.html: growth value -3 != 3 in gdp1q25-adv.pdf",
    );
    expect(first(figure(-3n), { ok: false, reason: "no sentence" })).toMatch(
      /^gdp1q25-adv\.html: growth headline /,
    );
    const refused = { ok: false, reason: "not a readable PDF" } as const;
    expect(first(refused, refused)).toBe("gdp1q25-adv.html: growth refused, but only in the PDF");
  });
});
