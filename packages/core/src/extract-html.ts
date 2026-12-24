/**
 * The same figures read from BEA's web page for a release ("bea-gdp-headline-html/1", "bea-pce-prices-html/1").
 *
 * BEA ends this release's PDF in January 2027 and keeps the web page, so the figures must be readable there too.
 * Only the release itself is read: the embargo line, the release number, the title and the body. They go through the
 * same rules as page 1 of the PDF, so whatever is ambiguous there is refused here.
 */
import { BEA_GDP_HTML_EXTRACTOR_ID, BEA_PCE_HTML_EXTRACTOR_ID } from "./constants";
import { extractReleaseFromPages, normalizeText, type ExtractResult, type GdpExtraction, type ReleaseFigures } from "./extract";

const START = 'class="row release-embargo"';
/** The next tab of the page ("Related Materials"). */
const END = 'id="menu1"';

const ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  apos: "'",
  gt: ">",
  ldquo: "\u201C",
  lsquo: "\u2018",
  lt: "<",
  mdash: "\u2014",
  nbsp: "\u00A0",
  ndash: "\u2013",
  quot: '"',
  rdquo: "\u201D",
  rsquo: "\u2019",
};

/** Text of an HTML fragment. Block ends become line breaks; an unknown entity stays as written. */
export function htmlToText(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<br\b[^>]*>|<\/(?:p|div|h[1-6]|li|tr|td|th)\s*>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (whole, dec?: string, hex?: string, name?: string) => {
      if (name) return ENTITIES[name] ?? whole;
      const code = dec ? Number(dec) : parseInt(hex!, 16);
      return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    });
}

export function extractReleaseFromHtml(html: string): ReleaseFigures {
  const refuse = (reason: string): ReleaseFigures => ({ growth: { ok: false, reason }, prices: { ok: false, reason } });
  const parts = html.split(START);
  if (parts.length !== 2) return refuse(`expected one release on the page, found ${parts.length - 1}`);
  const body = parts[1]!.slice(parts[1]!.indexOf(">") + 1).split(END);
  if (body.length !== 2) return refuse(`expected one end of the release, found ${body.length - 1}`);
  const release = body[0]!;
  const titles = [...release.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)];
  if (titles.length !== 1) return refuse(`expected one title, found ${titles.length}`);
  const title = normalizeText(htmlToText(titles[0]![1]!));
  const r = extractReleaseFromPages([htmlToText(release)]);
  const fromPage = (x: ExtractResult, extractor: GdpExtraction["extractor"]): ExtractResult =>
    x.ok ? { ok: true, extraction: { ...x.extraction, extractor, title } } : x;
  return { growth: fromPage(r.growth, BEA_GDP_HTML_EXTRACTOR_ID), prices: fromPage(r.prices, BEA_PCE_HTML_EXTRACTOR_ID) };
}

export const extractGdpFromHtml = (html: string): ExtractResult => extractReleaseFromHtml(html).growth;
