/**
 * The same headline read from BEA's web page for a release ("bea-gdp-headline-html/1").
 *
 * BEA ends this release's PDF in January 2027 and keeps the web page, so the figures must be readable there too.
 * Only the release itself is read: the embargo line, the release number, the title and the body. They go through the
 * same rules as page 1 of the PDF, so whatever is ambiguous there is refused here.
 */
import { BEA_GDP_HTML_EXTRACTOR_ID } from "./constants";
import { extractGdpFromPages, normalizeText, type ExtractResult } from "./extract";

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

export function extractGdpFromHtml(html: string): ExtractResult {
  const parts = html.split(START);
  if (parts.length !== 2) return { ok: false, reason: `expected one release on the page, found ${parts.length - 1}` };
  const body = parts[1]!.slice(parts[1]!.indexOf(">") + 1).split(END);
  if (body.length !== 2) return { ok: false, reason: `expected one end of the release, found ${body.length - 1}` };
  const release = body[0]!;
  const titles = [...release.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)];
  if (titles.length !== 1) return { ok: false, reason: `expected one title, found ${titles.length}` };
  const r = extractGdpFromPages([htmlToText(release)]);
  if (!r.ok) return r;
  return { ok: true, extraction: { ...r.extraction, extractor: BEA_GDP_HTML_EXTRACTOR_ID, title: normalizeText(htmlToText(titles[0]![1]!)) } };
}
