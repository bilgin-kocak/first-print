import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { GdpExtraction } from "@first-print/core/extract";
import { checkReleasePages } from "./release-pages";

const root = resolve(__dirname, "..");

describe("checkReleasePages", () => {
  it("reports every page it can't compare with a PDF", () => {
    const { pages, problems } = checkReleasePages(root, new Map());
    expect(pages).toBe(16);
    expect(problems).toHaveLength(16);
    expect(problems[0]).toBe("gdp1q25-adv.html: gdp1q25-adv.pdf has no extraction to compare with");
  });

  it("names the field that differs", () => {
    const other = { label: "ADV", period: 20251, value: 3n, releasedAt: 1746016200, beaRelease: "BEA 25\u201315" } as GdpExtraction;
    const { problems } = checkReleasePages(root, new Map([["gdp1q25-adv.pdf", other]]));
    expect(problems[0]).toBe("gdp1q25-adv.html: value -3 != 3 in gdp1q25-adv.pdf");
  });
});
