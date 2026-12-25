import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { extractReleaseFromHtml, htmlToText } from "../src/extract-html";

const root = join(__dirname, "../../..");
const json = <T>(rel: string) => JSON.parse(readFileSync(join(root, rel), "utf8")) as T;
const pages = json<{ entries: Array<{ file: string; pdf: string }> }>(
  "fixtures/bea-html/index.json",
).entries;
const pdfs = json<{
  entries: Array<{
    file: string;
    expected: { label: string; period: number; value: string; prices?: string };
    extraction: { released_at: string };
  }>;
}>("fixtures/bea/index.json").entries;

const page = (
  parts: Partial<Record<"embargo" | "title" | "body" | "after", string>> = {},
) => `<!DOCTYPE html>
<html><body><h1>News Release</h1>
<div class="row release-embargo"><div>${parts.embargo ?? "EMBARGOED UNTIL RELEASE AT 8:30 a.m. EST, Wednesday, November 25, 2026"}</div>
<div class="col-md-2">BEA 26&mdash;50</div></div>
<h1>${parts.title ?? "GDP (Second Estimate) and Corporate Profits, 3rd Quarter 2026"}</h1>
<div class="release-body"><p><a href="#">Real gross domestic product (GDP) increased at an annual rate of 4.3&nbsp;percent</a> in the third
quarter of 2026 (July, August, and September).</p>${parts.body ?? ""}</div>
<div id="menu1">${parts.after ?? ""}</div></body></html>`;

const growthIn = (html: string) => extractReleaseFromHtml(html).growth;

describe("BEA's web pages", () => {
  it.each(pages.map((p) => [p.file, p] as const))("%s gives the PDF's figures", (_file, p) => {
    const { growth: r, prices } = extractReleaseFromHtml(
      readFileSync(join(root, "fixtures/bea-html", p.file), "utf8"),
    );
    const pdf = pdfs.find((e) => e.file === p.pdf)!;
    expect(prices.ok).toBe(pdf.expected.prices !== undefined);
    if (prices.ok)
      expect(prices.extraction).toMatchObject({
        extractor: "bea-pce-prices-html/1",
        value: BigInt(pdf.expected.prices!),
      });
    expect(r.ok && r.extraction).toMatchObject({
      extractor: "bea-gdp-headline-html/1",
      label: pdf.expected.label,
      period: pdf.expected.period,
      value: BigInt(pdf.expected.value),
      releasedAtIso: pdf.extraction.released_at,
    });
  });

  it("reads one release with its own title and release number", () => {
    const r = growthIn(page());
    expect(r.ok && r.extraction).toMatchObject({
      label: "SECOND",
      value: 43n,
      beaRelease: "BEA 26\u201350",
      title: "GDP (Second Estimate) and Corporate Profits, 3rd Quarter 2026",
    });
  });

  it("doesn't mind attributes on the tags it looks for", () => {
    const styled = page()
      .replace('release-embargo"', 'release-embargo" data-x="1"')
      .replace("<h1>GDP", '<h1 class="page-title">GDP');
    expect(growthIn(styled)).toEqual(growthIn(page()));
  });
});

describe("refusals (fail closed)", () => {
  const headline =
    "<p>Real gross domestic product (GDP) increased at an annual rate of 3.4 percent in the third quarter of 2026.</p>";

  it("refuses a page with no release, or with two", () => {
    expect(growthIn("<html><h1>Page not found</h1></html>")).toEqual({
      ok: false,
      reason: "expected one release on the page, found 0",
    });
    const reason = "expected one release on the page, found 2";
    expect(extractReleaseFromHtml(page() + page())).toEqual({
      growth: { ok: false, reason },
      prices: { ok: false, reason },
    });
  });

  it("refuses a page whose release has no end, or more than one", () => {
    expect(growthIn(page().replace('id="menu1"', ""))).toEqual({
      ok: false,
      reason: "expected one end of the release, found 0",
    });
    expect(growthIn(page({ after: '<div id="menu1">' }))).toEqual({
      ok: false,
      reason: "expected one end of the release, found 2",
    });
  });

  it("refuses a second title or a second headline", () => {
    expect(growthIn(page({ body: "<h1>GDP (Third Estimate), 3rd Quarter 2026</h1>" }))).toEqual({
      ok: false,
      reason: "expected one title, found 2",
    });
    expect(growthIn(page({ body: headline }))).toEqual({
      ok: false,
      reason: "expected one headline sentence, found 2",
    });
  });

  it("applies the PDF's rules to the title and the embargo line", () => {
    expect(growthIn(page({ title: "GDP (Second Estimate), 2nd Quarter 2026" }))).toEqual({
      ok: false,
      reason: "headline quarter Q3 2026 != title quarter Q2 2026",
    });
    expect(growthIn(page({ embargo: "" }))).toEqual({
      ok: false,
      reason: "expected one embargo line on page 1, found 0",
    });
  });

  it("ignores text outside the release and in scripts, styles and comments", () => {
    const hidden = `<script>"${headline}"</script><style>/* ${headline} */</style><!-- ${headline} -->`;
    const r = growthIn(page({ body: hidden, after: headline }));
    expect(r.ok && r.extraction.value).toBe(43n);
  });

  it("decodes the entities it knows and leaves the rest alone", () => {
    expect(htmlToText("a&amp;b &#8212; &#x2014; &madeup; &#1114111; &#1114112;")).toBe(
      "a&b \u2014 \u2014 &madeup; \u{10FFFF} &#1114112;",
    );
    expect(htmlToText("&lsquo;&rsquo;&ldquo;&rdquo;&ndash;&mdash;&nbsp;&lt;&gt;&quot;&apos;")).toBe(
      "\u2018\u2019\u201C\u201D\u2013\u2014\u00A0<>\"'",
    );
  });

  it("ends a line where a block ends", () => {
    expect(htmlToText('<h2 class="x">a</h2><p>b</p ><b>c</b><br class="y">d<br>e')).toBe(
      "a\nb\nc\nd\ne",
    );
  });
});
