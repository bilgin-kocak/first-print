import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { sha256Hex } from "../src";
import {
  extractGdpFromPages,
  extractGdpFromPdf,
  extractReleaseFromPages,
  extractReleaseFromPdf,
  joinTextItems,
  normalizeText,
  parseEmbargo,
  pdfToPages,
} from "../src/extract";

const root = join(__dirname, "../../..");
const index = JSON.parse(readFileSync(join(root, "fixtures/bea/index.json"), "utf8")) as {
  entries: Array<{
    file: string;
    sha256: string;
    expected: { label: string; period: number; value: string; prices?: string };
  }>;
};
const pdf = (file: string) => new Uint8Array(readFileSync(join(root, "fixtures/bea", file)));

describe("extractor golden tests on every BEA fixture", () => {
  it.each(index.entries.map((e) => [e.file, e] as const))("%s", async (_file, e) => {
    const r = await extractGdpFromPdf(pdf(e.file));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.extraction.label).toBe(e.expected.label);
    expect(r.extraction.period).toBe(e.expected.period);
    expect(r.extraction.value.toString()).toBe(e.expected.value);
  });

  it("reads the Q3 2026 second estimate exactly", async () => {
    const r = await extractGdpFromPdf(pdf("gdp3q26-2nd.pdf"));
    expect(r.ok && r.extraction).toMatchObject({
      label: "SECOND",
      titleWord: "Second",
      period: 20263,
      value: 43n,
      valueText: "4.3",
      releasedAtIso: "2026-11-25T13:30:00Z",
      beaRelease: "BEA 26\u201350",
      extractor: "bea-gdp-headline/1",
    });
  });

  it("encodes a decrease as a negative value", async () => {
    const r = await extractGdpFromPdf(pdf("gdp1q25-adv.pdf"));
    expect(r.ok && [r.extraction.value, r.extraction.valueText]).toEqual([-3n, "-0.3"]);
  });

  it("uses the title, not the 'Next release' note that names the following estimate", async () => {
    const pages = await pdfToPages(pdf("gdp3q26-2nd.pdf"));
    const whole = normalizeText(pages.join("\n"));
    expect([...whole.matchAll(/\((Advance|Second|Third) Estimate\)/g)].map((m) => m[1])).toEqual(
      expect.arrayContaining(["Second", "Third"]),
    );
    const r = extractGdpFromPages(pages);
    expect(r.ok && r.extraction.label).toBe("SECOND");
  });

  it("never mutates or detaches the input buffer (pdfjs-dist 6 detaches what it is given)", async () => {
    const bytes = pdf("gdp3q26-adv.pdf");
    const before = sha256Hex(bytes);
    await extractGdpFromPdf(bytes);
    expect(bytes.byteLength).toBeGreaterThan(0);
    expect(sha256Hex(bytes)).toBe(before);
  });

  it("reads every page, the last one too", async () => {
    const pages = await pdfToPages(pdf("gdp3q26-2nd.pdf"));
    expect(pages).toHaveLength(5);
    for (const page of pages) expect(page.length).toBeGreaterThan(500);
  });

  it("refuses a file that is not a PDF", async () => {
    const r = await extractGdpFromPdf(new TextEncoder().encode("not a pdf"));
    expect(r).toEqual({ ok: false, reason: expect.stringMatching(/^not a readable PDF: \S/) });
  });
});

const EMBARGO =
  "EMBARGOED UNTIL RELEASE AT 8:30 a.m. EST, Wednesday, November 25, 2026 BEA 26\u201350\n";
const CONTACT = "Media: Someone 301-278-9003 someone@bea.gov\n";
const TITLE = "GDP (Second Estimate) and Corporate Profits,\n3rd Quarter 2026\n";
const HEADLINE =
  "Real gross domestic product (GDP) increased at an annual rate of 4.3 percent in the third quarter of\n2026 (July, August, and September).\n";
const page1 = (parts: Partial<Record<"embargo" | "title" | "headline" | "extra", string>> = {}) =>
  (parts.embargo ?? EMBARGO) +
  CONTACT +
  (parts.title ?? TITLE) +
  (parts.headline ?? HEADLINE) +
  (parts.extra ?? "");

describe("extractor refusals (fail closed)", () => {
  it("refuses a document without pages", () => {
    expect(extractGdpFromPages([])).toEqual({ ok: false, reason: "document has no pages" });
  });

  it("accepts the well-formed synthetic page", () => {
    const r = extractGdpFromPages([
      page1(),
      "Next release: GDP (Third Estimate), 3rd Quarter 2026",
    ]);
    expect(r.ok && [r.extraction.label, r.extraction.value, r.extraction.title]).toEqual([
      "SECOND",
      43n,
      "GDP (Second Estimate) and Corporate Profits, 3rd Quarter 2026",
    ]);
  });

  it("refuses when there is no headline", () => {
    const r = extractGdpFromPages([page1({ headline: "Real GDP rose 4.3 percent.\n" })]);
    expect(r).toEqual({ ok: false, reason: "expected one headline sentence, found 0" });
  });

  it("refuses when the headline appears twice", () => {
    const r = extractGdpFromPages([page1({ extra: HEADLINE })]);
    expect(r).toEqual({ ok: false, reason: "expected one headline sentence, found 2" });
  });

  it("refuses when the headline is not on page 1", () => {
    const r = extractGdpFromPages([page1({ headline: "" }), HEADLINE]);
    expect(r).toEqual({ ok: false, reason: "headline sentence is not on page 1" });
  });

  it("refuses an unknown estimate name", () => {
    const r = extractGdpFromPages([page1({ title: "GDP (Fourth Estimate), 3rd Quarter 2026\n" })]);
    expect(r).toEqual({ ok: false, reason: "expected one estimate label in the title, found 0" });
  });

  it("refuses two labels in the title", () => {
    const r = extractGdpFromPages([
      page1({ title: "GDP (Second Estimate) (Third Estimate), 3rd Quarter 2026\n" }),
    ]);
    expect(r).toEqual({ ok: false, reason: "expected one estimate label in the title, found 2" });
  });

  it("refuses when the title quarter differs from the headline quarter", () => {
    const r = extractGdpFromPages([page1({ title: "GDP (Second Estimate), 2nd Quarter 2026\n" })]);
    expect(r).toEqual({ ok: false, reason: "headline quarter Q3 2026 != title quarter Q2 2026" });
  });

  it("refuses when the title year differs from the headline year", () => {
    const r = extractGdpFromPages([page1({ title: "GDP (Second Estimate), 3rd Quarter 2025\n" })]);
    expect(r).toEqual({ ok: false, reason: "headline quarter Q3 2026 != title quarter Q3 2025" });
  });

  it("refuses a title naming no quarter, or two different ones", () => {
    expect(extractGdpFromPages([page1({ title: "GDP (Second Estimate)\n" })])).toEqual({
      ok: false,
      reason: "no quarter in the title",
    });
    const two = "GDP (Second Estimate), 3rd Quarter 2026, 2nd Quarter 2026\n";
    expect(extractGdpFromPages([page1({ title: two })])).toEqual({
      ok: false,
      reason: "title names several quarters (3/2026, 2/2026)",
    });
  });

  it("keeps the last words before the headline as the title when no address ends the contacts", () => {
    const r = extractGdpFromPages([page1().replace(CONTACT, `${"contacts ".repeat(40)}\n`)]);
    const title = r.ok ? r.extraction.title : "";
    expect(title).toMatch(/contacts GDP \(Second Estimate\) .*, 3rd Quarter 2026$/);
    expect(title.length).toBeLessThanOrEqual(200);
  });

  it("writes a decrease of nothing without a sign", () => {
    const headline = HEADLINE.replace("increased", "decreased").replace("4.3", "0.0");
    const r = extractGdpFromPages([page1({ headline })]);
    expect(r.ok && [r.extraction.value, r.extraction.valueText]).toEqual([0n, "0.0"]);
  });

  it("reads a rate of two digits, as in the spring of 2020", () => {
    const headline = HEADLINE.replace("increased", "decreased").replace("4.3", "31.4");
    const r = extractGdpFromPages([page1({ headline })]);
    expect(r.ok && [r.extraction.value, r.extraction.valueText]).toEqual([-314n, "-31.4"]);
  });

  it("refuses a headline that runs on to page 2", () => {
    const cut = HEADLINE.indexOf(" in the third quarter");
    const pages = [page1({ headline: HEADLINE.slice(0, cut) }), HEADLINE.slice(cut + 1)];
    const r = extractGdpFromPages(pages);
    expect(r).toEqual({ ok: false, reason: "headline sentence is not on page 1" });
  });

  it("refuses without an embargo line", () => {
    const r = extractGdpFromPages([page1({ embargo: "BEA 26\u201350\n" })]);
    expect(r).toEqual({ ok: false, reason: "expected one embargo line on page 1, found 0" });
  });

  it("refuses an embargo line whose weekday does not match the date", () => {
    const r = extractGdpFromPages([
      page1({ embargo: "EMBARGOED UNTIL RELEASE AT 8:30 a.m. EST, Thursday, November 25, 2026\n" }),
    ]);
    expect(r).toEqual({ ok: false, reason: "embargo weekday does not match its date" });
  });

  it("refuses EDT in winter", () => {
    const r = extractGdpFromPages([
      page1({
        embargo: "EMBARGOED UNTIL RELEASE AT 8:30 a.m. EDT, Wednesday, November 25, 2026\n",
      }),
    ]);
    expect(r).toEqual({ ok: false, reason: "embargo zone EDT is wrong for that date" });
  });

  it.each([
    ["0:30 a.m. EST, Wednesday, November 25, 2026", "invalid embargo time"],
    ["13:30 p.m. EST, Wednesday, November 25, 2026", "invalid embargo time"],
    ["8:60 a.m. EST, Wednesday, November 25, 2026", "invalid embargo time"],
    ["8:30 a.m. EST, Wednesday, November 31, 2026", "invalid embargo date"],
  ])("refuses a release at %s", (time, reason) => {
    expect(parseEmbargo(`EMBARGOED UNTIL RELEASE AT ${time}`)).toEqual({ ok: false, reason });
  });
});

describe("text handling", () => {
  it("joins pdfjs items without spaces so '(GDP' + ') increased' stays intact", () => {
    const raw = joinTextItems([
      { str: "Real gross domestic product (GDP" },
      { str: ") increased at an annual rate of 4.3 percent" },
      { str: " " },
      { str: "in the third quarter of", hasEOL: true },
      { str: "2026 (July)" },
    ]);
    expect(normalizeText(raw)).toBe(
      "Real gross domestic product (GDP) increased at an annual rate of 4.3 percent in the third quarter of 2026 (July)",
    );
  });

  it("leaves out the marks in a page's content that carry no text", () => {
    expect(joinTextItems([{ str: "4.3" }, {}, { str: " percent" }])).toBe("4.3 percent");
  });

  it("removes whitespace inside parentheses and joins line-end hyphenation", () => {
    expect(normalizeText("(  GDP  )  in- \n   creased")).toBe("(GDP) increased");
    expect(normalizeText("in-\ncreased, de-  \ncreased")).toBe("increased, decreased");
  });

  it("drops soft hyphens and takes every kind of space for a space", () => {
    expect(normalizeText("in\u00ADcreased\u00A04.3\u200Bpercent")).toBe("increased 4.3 percent");
  });

  it("converts EST and EDT embargo times to UTC", () => {
    expect(
      parseEmbargo("EMBARGOED UNTIL RELEASE AT 8:30 a.m. EST, Wednesday, December 23, 2026"),
    ).toEqual({
      ok: true,
      releasedAt: Date.UTC(2026, 11, 23, 13, 30) / 1000,
    });
    expect(
      parseEmbargo("EMBARGOED UNTIL RELEASE AT 8:30 a.m. EDT, Thursday, October 29, 2026"),
    ).toEqual({
      ok: true,
      releasedAt: Date.UTC(2026, 9, 29, 12, 30) / 1000,
    });
  });

  it.each([
    ["12:15 a.m.", 5, 15],
    ["1:00 a.m.", 6, 0],
    ["10:59 a.m.", 15, 59],
    ["12:15 p.m.", 17, 15],
    ["1:00 p.m.", 18, 0],
  ])("reads %s on a twelve-hour clock", (time, hour, minute) => {
    expect(
      parseEmbargo(`EMBARGOED UNTIL RELEASE AT ${time} EST, Wednesday, December 23, 2026`),
    ).toEqual({ ok: true, releasedAt: Date.UTC(2026, 11, 23, hour, minute) / 1000 });
  });
});

describe("PCE prices from the same release", () => {
  const page = (prices: string, title = "GDP (Third Estimate), 2nd Quarter 2026") =>
    `EMBARGOED UNTIL RELEASE AT 8:30 a.m. EDT, Wednesday, September 30, 2026 ${title} Real gross domestic product (GDP) increased at an annual rate of 2.2 percent in the second quarter of 2026. ${prices}`;
  const sentence =
    "The personal consumption expenditures (PCE) price index increased 5.0 percent, revised down 0.3 percentage point.";
  const before = (quarter: string) =>
    `The price index for gross domestic purchases increased 5.6 percent in the ${quarter} quarter, revised down 0.2 percentage point from the previous estimate. `;
  const read = (prices: string, title?: string) =>
    extractReleaseFromPages([page(prices, title)]).prices;

  it.each(index.entries.map((e) => [e.file, e] as const))("%s", async (_file, e) => {
    const { growth, prices } = await extractReleaseFromPdf(pdf(e.file));
    expect(growth.ok).toBe(true);
    if (e.expected.prices === undefined) {
      expect(prices).toEqual({
        ok: false,
        reason: `US_PCE_PRICES_SAAR has no ${e.expected.label} estimate`,
      });
      return;
    }
    expect(prices.ok && prices.extraction).toMatchObject({
      series: "US_PCE_PRICES_SAAR",
      extractor: "bea-pce-prices/1",
      label: e.expected.label,
      period: e.expected.period,
      value: BigInt(e.expected.prices),
      releasedAt: growth.ok && growth.extraction.releasedAt,
    });
  });

  it("takes the whole index, not the one without food and energy, and keeps the sign", () => {
    const core =
      "The PCE price index excluding food and energy increased 3.1 percent, revised down 0.1 percentage point.";
    const r = read(before("second") + sentence + core);
    expect(r.ok && [r.extraction.value, r.extraction.headline]).toEqual([
      50n,
      "The personal consumption expenditures (PCE) price index increased 5.0 percent",
    ]);
    const fell = read(
      before("second") + sentence.replace("increased", "decreased").replace("5.0", "0.4"),
    );
    expect(fell.ok && [fell.extraction.value, fell.extraction.valueText]).toEqual([-4n, "-0.4"]);
    const flat = read(before("second") + sentence.replace("5.0", "0.0"));
    expect(flat.ok && [flat.extraction.value, flat.extraction.valueText]).toEqual([0n, "0.0"]);
  });

  it("reads rates of two digits, and a sentence that runs on to the next page", () => {
    const text = page((before("second") + sentence).replace("5.6", "10.6").replace("5.0", "11.0"));
    const cut = text.indexOf(" price index increased");
    const { prices } = extractReleaseFromPages([text.slice(0, cut), text.slice(cut + 1)]);
    expect(prices.ok && prices.extraction.value).toBe(110n);
  });

  it.each([
    ["no sentence", "", "expected one sentence on PCE prices, found 0 with 0 in the known form"],
    [
      "two sentences",
      before("second") + sentence + before("second") + sentence,
      "expected one sentence on PCE prices, found 2 with 2 in the known form",
    ],
    [
      "a second sentence in another wording",
      `${before("second")}${sentence} The personal consumption expenditures (PCE) price index was revised.`,
      "expected one sentence on PCE prices, found 2 with 1 in the known form",
    ],
    [
      "another wording",
      `${before("second")}The personal consumption expenditures (PCE) price index was unchanged.`,
      "expected one sentence on PCE prices, found 1 with 0 in the known form",
    ],
    [
      "no quarter named before it",
      sentence,
      "expected one sentence on PCE prices, found 1 with 0 in the known form",
    ],
    ["another quarter", before("first") + sentence, "prices are for Q1, the title says Q2"],
  ])("refuses %s, and still gives growth", (_name, prices, reason) => {
    const r = extractReleaseFromPages([page(prices)]);
    expect(r.prices).toEqual({ ok: false, reason });
    expect(r.growth.ok).toBe(true);
  });

  it("gives no prices when the release itself is refused", () => {
    const reason = "headline quarter Q2 2026 != title quarter Q3 2026";
    expect(read(before("second") + sentence, "GDP (Third Estimate), 3rd Quarter 2026")).toEqual({
      ok: false,
      reason,
    });
  });
});
