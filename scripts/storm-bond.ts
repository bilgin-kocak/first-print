/**
 * What fixtures/cases/mexico-storm-bond-2015.json and jamaica-storm-bond-2025.json hold: the
 * outcome of two bonds that paid by a hurricane's central pressure, a figure the US National
 * Hurricane Center gives twice (fixtures/storms/), and the terms of the first. Every number is read
 * out of the sentence quoted next to it. Refuses sources that don't say it, or don't agree with
 * each other.
 */
import { MONTHS, isoSeconds, utcDay } from "@first-print/core";
import { htmlToText } from "@first-print/core/extract-html";
import { sentence } from "./market-evidence";

export interface Page {
  url: string;
  html: string;
}
export interface Paper {
  url: string;
  sha256: string;
  text: string;
}

export interface Quote {
  source_url: string;
  /** The day the source came out, when it says so. */
  date?: string;
  sha256?: string;
  quote: string;
}

export interface StormBond {
  retrieved_at: string;
  bond: string;
  /** The center's number for the storm, as in fixtures/storms/. */
  storm: string;
  usd_millions: number;
  /** At or below this pressure the whole amount went to Mexico. */
  all_up_to_mb: number;
  /** Above it, and up to this one, half did. */
  half_up_to_mb: number;
  usd_millions_paid: number;
  terms: { all: Quote; half: Quote; version: Quote; fallback: Quote };
  /** The center on its own two figures. */
  center: Quote;
  paid: { calculated: Quote; confirmed: Quote };
  market: Quote & { usd_billions: number };
}

export interface StormBondSources {
  /** The trade press the morning after the landfall, and on the day the outcome was known. */
  after: Page;
  outcome: Page;
  market: Page;
  /** The center's report, and the World Bank on what Mexico received. */
  report: Paper;
  worldBank: Paper;
}

const BOND = "MultiCat Mexico Ltd. (Series 2012-1) Class C";

function published(p: Page): string {
  const day = /"datePublished":"(\d{4}-\d{2}-\d{2})T/.exec(p.html)?.[1];
  if (!day) throw new Error(`${p.url} has no date`);
  return day;
}

const fromPage = (p: Page, start: string): Quote => ({
  source_url: p.url,
  date: published(p),
  quote: sentence(htmlToText(p.html), start),
});
/** The text of a PDF, with a word that a line break splits at its own hyphen made whole again. */
const flat = (p: Paper) => p.text.replace(/(\w-)\s+(?=[a-z])/g, "$1").replace(/\s+/g, " ");
const fromPaper = (p: Paper, quote: string): Quote => ({
  source_url: p.url,
  sha256: p.sha256,
  quote,
});

function numbers(q: Quote, re: RegExp): number[] {
  const m = re.exec(q.quote);
  if (!m) throw new Error(`"${q.quote}" doesn't read as expected`);
  return m.slice(1).map(Number);
}

export function toStormBond(s: StormBondSources, retrievedAt: string): StormBond {
  const all = fromPage(s.after, "The parametric trigger for the $100m");
  const half = fromPage(s.after, "A storm with pressure greater than");
  const calculated = fromPage(s.outcome, "Sources said this morning");
  const confirmed = fromPaper(
    s.worldBank,
    sentence(flat(s.worldBank), "In 2015, when Mexico was hit by Hurricane Patricia"),
  );
  const market = fromPage(s.market, "In addition, the outstanding catastrophe bond market size");
  // The rest of this sentence is on the next page, behind the footnotes.
  const [center] =
    /Operationally, Patricia was assessed .{0,120} pressure of 920 mb, but a post-analysis .{0,120} more rapidly/.exec(
      flat(s.report),
    ) ?? [];
  if (!center) throw new Error("the center's report doesn't say how its first figure changed");
  if (![s.after, s.outcome].every((p) => htmlToText(p.html).includes(BOND)))
    throw new Error(`a source isn't about ${BOND}`);

  const [allUpTo, amount] = numbers(
    all,
    /pressure of less than or equal to (\d+)mb, then the \$(\d+)m tranche would be a total loss/,
  );
  const [above, halfUpTo, halfAmount] = numbers(
    half,
    /greater than (\d+)mb, but less than or equal to (\d+)mb would cause a 50% loss of principal to the tranche, so \$(\d+)m/,
  );
  const [paid] = numbers(calculated, /an event payment of \$(\d+)m is due on the \$100m tranche/);
  const [received] = numbers(confirmed, /it received a US\$(\d+) million payout/);
  if (above !== allUpTo || amount !== 100 || halfAmount !== amount / 2)
    throw new Error("the bond's steps don't fit together");
  if (paid !== received)
    throw new Error(`the trade press says ${paid} million was due, the World Bank ${received}`);

  const [, storm] = /\(([A-Z]{2}\d{6})\)/.exec(s.report.text) ?? [];
  if (!storm) throw new Error("the center's report doesn't number its storm");

  return {
    retrieved_at: retrievedAt,
    bond: BOND,
    storm,
    usd_millions: amount,
    all_up_to_mb: allUpTo!,
    half_up_to_mb: halfUpTo!,
    usd_millions_paid: paid!,
    terms: {
      all,
      half,
      version: fromPage(s.after, "The cat bond calculation agreement"),
      fallback: fromPage(s.outcome, "Apparently there was a time limit on this"),
    },
    center: fromPaper(s.report, center),
    paid: { calculated, confirmed },
    market: {
      ...market,
      usd_billions: numbers(market, /exceeded \$(\d+) billion for the first time/)[0]!,
    },
  };
}

/** The bond that paid Jamaica on the first figures, without waiting for the report. */
export interface QuickBond {
  retrieved_at: string;
  usd_millions: number;
  /** The storm came ashore, and Jamaica had the money. */
  landfall: string;
  paid: string;
  days: number;
  quotes: { landfall: Quote; paid: Quote; trigger: Quote };
}

/** "October 28, 2025" as "2025-10-28" */
function isoDay(printed: string): string {
  const [, month, day, year] = /^([A-Z][a-z]+) (\d{1,2}), (\d{4})$/.exec(printed) ?? [];
  const at = utcDay(Number(year), (MONTHS as readonly string[]).indexOf(month!), Number(day));
  if (at === undefined) throw new Error(`"${printed}" isn't a date`);
  return isoSeconds(at).slice(0, 10);
}

/** Reads the World Bank's case study of Jamaica's bond. */
export function toQuickBond(study: Paper, retrievedAt: string): QuickBond {
  const text = flat(study);
  const landfall = sentence(text, "Category 5 hurricane Melissa hit Jamaica on");
  const paid = sentence(text, "Jamaica received the funds on");
  const [trigger] = /Parametric CAT-in-a-grid, based on central pressure/.exec(text) ?? [];
  if (!trigger) throw new Error("the case study doesn't say what Jamaica's bond pays on");
  const [, hit, millions] =
    /on ([A-Z][a-z]+ \d+, \d{4}), triggering a full payout of \$(\d+) million\.$/.exec(landfall) ??
    [];
  const [, received] =
    /^Jamaica received the funds on ([A-Z][a-z]+ \d+, \d{4}) and the bond was fully redeemed\.$/.exec(
      paid,
    ) ?? [];
  if (!hit || !received) throw new Error("the case study doesn't read as expected");
  const [from, to] = [isoDay(hit), isoDay(received)];
  return {
    retrieved_at: retrievedAt,
    usd_millions: Number(millions),
    landfall: from,
    paid: to,
    days: (Date.parse(to) - Date.parse(from)) / 86_400_000,
    quotes: {
      landfall: fromPaper(study, landfall),
      paid: fromPaper(study, paid),
      trigger: fromPaper(study, trigger),
    },
  };
}
