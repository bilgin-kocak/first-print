/**
 * Reads two figures from BEA's GDP release: real GDP growth ("bea-gdp-headline/1") and the change in the PCE price
 * index ("bea-pce-prices/1"). Each becomes a claim of its own, backed by the hash of the same document.
 *
 * Deterministic and fail-closed: any ambiguity (no headline, several headlines, no or several title labels,
 * title quarter != headline quarter, missing or inconsistent embargo line) is a refusal, never a guess. A release
 * whose growth figure is refused gives no price figure either.
 *
 * Known traps, all covered by tests:
 *  - pdfjs splits "(GDP" and ") increased" into separate text items, so items are joined with "" and
 *    whitespace just inside parentheses is removed;
 *  - every release also names the *next* release ("Next release: ... GDP (Third Estimate)"), so the label is read
 *    only from the page-1 title block that precedes the headline;
 *  - pdfjs-dist 6 detaches the buffer it is given, so it always receives a copy.
 */
import {
  BEA_GDP_EXTRACTOR_ID,
  BEA_PCE_EXTRACTOR_ID,
  BEA_TITLE_LABELS,
  SERIES,
  gdpSeries,
  quarterPeriod,
  type BEA_GDP_HTML_EXTRACTOR_ID,
  type BEA_PCE_HTML_EXTRACTOR_ID,
} from "./constants";
import { type LandfallExtraction, extractLandfallReport, extractLandfallUpdate } from "./nhc";

/** One figure from a GDP release. */
export interface GdpExtraction {
  extractor: typeof BEA_GDP_EXTRACTOR_ID | typeof BEA_PCE_EXTRACTOR_ID | typeof BEA_GDP_HTML_EXTRACTOR_ID | typeof BEA_PCE_HTML_EXTRACTOR_ID;
  series: ReturnType<typeof gdpSeries> | typeof SERIES.US_PCE_PRICES_SAAR.id;
  /** Oracle label: ADV | SECOND | THIRD | INITIAL | UPDATED */
  label: string;
  /** Word in the title, e.g. "Second" */
  titleWord: string;
  year: number;
  quarter: number;
  /** YYYYQ */
  period: number;
  /** Value at the series scale (1 decimal): 4.3% -> 43n, -0.3% -> -3n */
  value: bigint;
  /** Human-readable value as printed, with sign: "4.3", "-0.3" */
  valueText: string;
  /** Official release time (unix seconds) from the embargo line */
  releasedAt: number;
  releasedAtIso: string;
  /** e.g. "BEA 26–50", or null if the PDF has no release number */
  beaRelease: string | null;
  title: string;
  /** The words that state the figure. */
  headline: string;
}

export type ExtractResult = { ok: true; extraction: GdpExtraction } | { ok: false; reason: string };

/** The figures that one release states. */
export interface ReleaseFigures {
  growth: ExtractResult;
  prices: ExtractResult;
}
export type ReleaseFigure = keyof ReleaseFigures;

export const HEADLINE_RE =
  /Real gross domestic product \(GDP\) (increased|decreased) at an annual rate of (\d+\.\d) percent in the (first|second|third|fourth) quarter of (\d{4})/g;
/** The sentence on PCE prices with the one before it, which names the quarter. */
export const PRICES_RE =
  /The price index for gross domestic purchases (?:increased|decreased) \d+\.\d percent in the (first|second|third|fourth) quarter, (?:[^.]|\.\d)*\. The personal consumption expenditures \(PCE\) price index (increased|decreased) (\d+\.\d) percent\b/g;
const PRICES_NAME_RE = /The personal consumption expenditures \(PCE\) price index\b/g;
const TITLE_LABEL_RE = /\((Advance|Second|Third|Initial|Updated) Estimate\)/g;
const TITLE_QUARTER_RE = /\b([1-4])(?:st|nd|rd|th) Quarter (?:and Year )?(\d{4})\b/g;
const EMBARGO_RE =
  /EMBARGOED UNTIL RELEASE AT (\d{1,2}):(\d{2}) ([ap])\.m\. (EST|EDT), (Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday), (January|February|March|April|May|June|July|August|September|October|November|December) (\d{1,2}), (\d{4})/g;
const BEA_RELEASE_RE = /\bBEA (\d{2})[\u2013\u2014-](\d{2,3})\b/;

const QUARTER_WORDS: Record<string, number> = { first: 1, second: 2, third: 3, fourth: 4 };
const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** Unicode NFKC, soft hyphens removed, end-of-line hyphenation joined, whitespace collapsed. */
export function normalizeText(raw: string): string {
  return raw
    .normalize("NFKC")
    .replace(/\u00AD/g, "")
    .replace(/([A-Za-z])-[ \t]*\n\s*([a-z])/g, "$1$2")
    .replace(/[\u00A0\u2000-\u200B\u202F\u205F\u3000]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/\(\s+/g, "(")
    .replace(/\s+\)/g, ")")
    .trim();
}

/** US daylight-saving rule since 2007: second Sunday of March 07:00 UTC to first Sunday of November 06:00 UTC. */
function isUsEasternDst(year: number, month: number, day: number): boolean {
  const nthSunday = (m: number, n: number) => {
    const first = new Date(Date.UTC(year, m, 1)).getUTCDay();
    return 1 + ((7 - first) % 7) + 7 * (n - 1);
  };
  const start = nthSunday(2, 2);
  const end = nthSunday(10, 1);
  const md = month * 100 + day;
  return md > 2 * 100 + start - 1 && md < 10 * 100 + end;
}

/** Parse the embargo line into a unix timestamp; refuses on anything inconsistent. */
export function parseEmbargo(page1: string): { ok: true; releasedAt: number } | { ok: false; reason: string } {
  const matches = [...page1.matchAll(EMBARGO_RE)];
  if (matches.length !== 1) return { ok: false, reason: `expected one embargo line on page 1, found ${matches.length}` };
  const m = matches[0]!;
  let hour = Number(m[1]);
  const minute = Number(m[2]);
  const ampm = m[3];
  const zone = m[4]!;
  const weekday = m[5]!;
  const month = MONTHS.indexOf(m[6]!);
  const day = Number(m[7]);
  const year = Number(m[8]);
  if (hour < 1 || hour > 12 || minute > 59) return { ok: false, reason: "invalid embargo time" };
  if (ampm === "p" && hour !== 12) hour += 12;
  if (ampm === "a" && hour === 12) hour = 0;
  const date = new Date(Date.UTC(year, month, day));
  if (date.getUTCMonth() !== month || date.getUTCDate() !== day) return { ok: false, reason: "invalid embargo date" };
  if (WEEKDAYS[date.getUTCDay()] !== weekday) return { ok: false, reason: "embargo weekday does not match its date" };
  const dst = isUsEasternDst(year, month, day);
  if ((zone === "EDT") !== dst) return { ok: false, reason: `embargo zone ${zone} is wrong for that date` };
  const offsetHours = zone === "EDT" ? 4 : 5;
  return { ok: true, releasedAt: Date.UTC(year, month, day, hour + offsetHours, minute) / 1000 };
}

function scaleOneDecimal(text: string, negative: boolean): bigint {
  const [whole, frac] = text.split(".");
  const v = BigInt(whole!) * 10n + BigInt(frac!);
  return negative ? -v : v;
}

/**
 * Extract from already-joined page texts (raw, before normalization).
 * `pages[0]` must be page 1.
 */
export function extractGdpFromPages(pages: readonly string[]): ExtractResult {
  if (pages.length === 0) return { ok: false, reason: "document has no pages" };
  const page1 = normalizeText(pages[0]!);
  const all = normalizeText(pages.join("\n"));

  const headlines = [...all.matchAll(HEADLINE_RE)];
  if (headlines.length !== 1) return { ok: false, reason: `expected one headline sentence, found ${headlines.length}` };
  const page1Headlines = [...page1.matchAll(HEADLINE_RE)];
  if (page1Headlines.length !== 1) return { ok: false, reason: "headline sentence is not on page 1" };
  const h = page1Headlines[0]!;
  const prefix = page1.slice(0, h.index);

  const labels = [...prefix.matchAll(TITLE_LABEL_RE)];
  if (labels.length !== 1) return { ok: false, reason: `expected one estimate label in the title, found ${labels.length}` };
  const titleWord = labels[0]![1]!;
  const label = BEA_TITLE_LABELS[titleWord];
  if (!label) return { ok: false, reason: `unknown title label ${titleWord}` };

  const quarters = [...prefix.matchAll(TITLE_QUARTER_RE)].map((m) => `${m[1]}/${m[2]}`);
  if (quarters.length === 0) return { ok: false, reason: "no quarter in the title" };
  if (new Set(quarters).size !== 1) return { ok: false, reason: `title names several quarters (${quarters.join(", ")})` };
  const [titleQuarter, titleYear] = quarters[0]!.split("/").map(Number) as [number, number];

  const quarter = QUARTER_WORDS[h[3]!]!;
  const year = Number(h[4]);
  if (quarter !== titleQuarter || year !== titleYear) {
    return { ok: false, reason: `headline quarter Q${quarter} ${year} != title quarter Q${titleQuarter} ${titleYear}` };
  }

  const embargo = parseEmbargo(page1);
  if (!embargo.ok) return embargo;

  const negative = h[1] === "decreased";
  const value = scaleOneDecimal(h[2]!, negative);
  if (SERIES.US_REAL_GDP_SAAR.scale !== 1) throw new Error("series scale changed; update the extractor");

  const rel = page1.match(BEA_RELEASE_RE);
  const contactEnd = prefix.lastIndexOf("@bea.gov");
  const title = (contactEnd >= 0 ? prefix.slice(contactEnd + "@bea.gov".length) : prefix.slice(-200)).trim();

  return {
    ok: true,
    extraction: {
      extractor: BEA_GDP_EXTRACTOR_ID,
      series: gdpSeries(label),
      label,
      titleWord,
      year,
      quarter,
      period: quarterPeriod(year, quarter),
      value,
      valueText: `${negative && value !== 0n ? "-" : ""}${h[2]}`,
      releasedAt: embargo.releasedAt,
      releasedAtIso: new Date(embargo.releasedAt * 1000).toISOString().replace(".000Z", "Z"),
      beaRelease: rel ? `BEA ${rel[1]}\u2013${rel[2]}` : null,
      title,
      headline: h[0],
    },
  };
}

/** Both figures from already-joined page texts. */
export function extractReleaseFromPages(pages: readonly string[]): ReleaseFigures {
  const growth = extractGdpFromPages(pages);
  return { growth, prices: growth.ok ? readPrices(growth.extraction, normalizeText(pages.join("\n"))) : growth };
}

/** Estimate, quarter and release time come from the same title and embargo line as the growth figure. */
function readPrices(release: GdpExtraction, text: string): ExtractResult {
  const { id, labels, scale } = SERIES.US_PCE_PRICES_SAAR;
  if (scale !== 1) throw new Error("series scale changed; update the extractor");
  if (!(labels as readonly string[]).includes(release.label)) return { ok: false, reason: `${id} has no ${release.label} estimate` };
  const named = text.match(PRICES_NAME_RE)?.length ?? 0;
  const found = [...text.matchAll(PRICES_RE)];
  if (named !== 1 || found.length !== 1) {
    return { ok: false, reason: `expected one sentence on PCE prices, found ${named} with ${found.length} in the known form` };
  }
  const m = found[0]!;
  const quarter = QUARTER_WORDS[m[1]!]!;
  if (quarter !== release.quarter) return { ok: false, reason: `prices are for Q${quarter}, the title says Q${release.quarter}` };
  const value = scaleOneDecimal(m[3]!, m[2] === "decreased");
  return {
    ok: true,
    extraction: {
      ...release,
      extractor: BEA_PCE_EXTRACTOR_ID,
      series: id,
      value,
      valueText: `${value < 0n ? "-" : ""}${m[3]}`,
      headline: m[0].slice(m[0].lastIndexOf("The personal")),
    },
  };
}

interface TextItemLike {
  str?: string;
  hasEOL?: boolean;
}

/** Join pdfjs text items without inserting spaces; pdfjs marks line ends with hasEOL. */
export function joinTextItems(items: readonly TextItemLike[]): string {
  let out = "";
  for (const it of items) {
    if (typeof it.str !== "string") continue;
    out += it.str;
    if (it.hasEOL) out += "\n";
  }
  return out;
}

/** Text of every page, using the pinned pdfjs-dist legacy build. The input buffer is never modified. */
export async function pdfToPages(bytes: Uint8Array): Promise<string[]> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = pdfjs.getDocument({
    data: new Uint8Array(bytes),
    disableFontFace: true,
    useSystemFonts: false,
    verbosity: 0,
  });
  try {
    const doc = await task.promise;
    const pages: string[] = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const content = await page.getTextContent();
      pages.push(joinTextItems(content.items as TextItemLike[]));
      page.cleanup();
    }
    return pages;
  } finally {
    await task.destroy();
  }
}

export async function extractReleaseFromPdf(bytes: Uint8Array): Promise<ReleaseFigures> {
  let pages: string[];
  try {
    pages = await pdfToPages(bytes);
  } catch (e) {
    const unreadable: ExtractResult = { ok: false, reason: `not a readable PDF: ${(e as Error).message}` };
    return { growth: unreadable, prices: unreadable };
  }
  return extractReleaseFromPages(pages);
}

export const extractGdpFromPdf = async (bytes: Uint8Array): Promise<ExtractResult> => (await extractReleaseFromPdf(bytes)).growth;

/** A storm document as downloaded: the report is a PDF, the bulletin plain text. */
export async function extractLandfall(file: Uint8Array): Promise<LandfallExtraction> {
  const isPdf = new TextDecoder("latin1").decode(file.subarray(0, 5)) === "%PDF-";
  return isPdf ? extractLandfallReport(await pdfToPages(file)) : extractLandfallUpdate(new TextDecoder().decode(file));
}
