import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { sha256Hex } from "../src";
import {
  extractGdpFromPages,
  extractGdpFromPdf,
  joinTextItems,
  normalizeText,
  parseEmbargo,
  pdfToPages,
} from "../src/extract";

const root = join(__dirname, "../../..");
const index = JSON.parse(readFileSync(join(root, "fixtures/bea/index.json"), "utf8")) as {
  entries: Array<{ file: string; sha256: string; expected: { label: string; period: number; value: string } }>;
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

  it("refuses a file that is not a PDF", async () => {
    const r = await extractGdpFromPdf(new TextEncoder().encode("not a pdf"));
    expect(r.ok).toBe(false);
  });
});

const EMBARGO = "EMBARGOED UNTIL RELEASE AT 8:30 a.m. EST, Wednesday, November 25, 2026 BEA 26\u201350\n";
const CONTACT = "Media: Someone 301-278-9003 someone@bea.gov\n";
const TITLE = "GDP (Second Estimate) and Corporate Profits,\n3rd Quarter 2026\n";
const HEADLINE =
  "Real gross domestic product (GDP) increased at an annual rate of 4.3 percent in the third quarter of\n2026 (July, August, and September).\n";
const page1 = (parts: Partial<Record<"embargo" | "title" | "headline" | "extra", string>> = {}) =>
  (parts.embargo ?? EMBARGO) + CONTACT + (parts.title ?? TITLE) + (parts.headline ?? HEADLINE) + (parts.extra ?? "");

describe("extractor refusals (fail closed)", () => {
  it("accepts the well-formed synthetic page", () => {
    const r = extractGdpFromPages([page1(), "Next release: GDP (Third Estimate), 3rd Quarter 2026"]);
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
    const r = extractGdpFromPages([page1({ title: "GDP (Second Estimate) (Third Estimate), 3rd Quarter 2026\n" })]);
    expect(r).toEqual({ ok: false, reason: "expected one estimate label in the title, found 2" });
  });

  it("refuses when the title quarter differs from the headline quarter", () => {
    const r = extractGdpFromPages([page1({ title: "GDP (Second Estimate), 2nd Quarter 2026\n" })]);
    expect(r).toEqual({ ok: false, reason: "headline quarter Q3 2026 != title quarter Q2 2026" });
  });

  it("refuses a title naming two different quarters", () => {
    const r = extractGdpFromPages([page1({ title: "GDP (Second Estimate), 3rd Quarter 2026, 2nd Quarter 2026\n" })]);
    expect(r.ok).toBe(false);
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
      page1({ embargo: "EMBARGOED UNTIL RELEASE AT 8:30 a.m. EDT, Wednesday, November 25, 2026\n" }),
    ]);
    expect(r).toEqual({ ok: false, reason: "embargo zone EDT is wrong for that date" });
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

  it("removes whitespace inside parentheses and joins line-end hyphenation", () => {
    expect(normalizeText("( GDP )  in-\n creased")).toBe("(GDP) increased");
  });

  it("converts EST and EDT embargo times to UTC", () => {
    expect(parseEmbargo("EMBARGOED UNTIL RELEASE AT 8:30 a.m. EST, Wednesday, December 23, 2026")).toEqual({
      ok: true,
      releasedAt: Date.UTC(2026, 11, 23, 13, 30) / 1000,
    });
    expect(parseEmbargo("EMBARGOED UNTIL RELEASE AT 8:30 a.m. EDT, Thursday, October 29, 2026")).toEqual({
      ok: true,
      releasedAt: Date.UTC(2026, 9, 29, 12, 30) / 1000,
    });
  });
});
