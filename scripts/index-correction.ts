/**
 * What fixtures/cases/us-cpi-error-2000.json holds: the US corrected its consumer price index in
 * 2000, and what its bonds and its pensions, which both follow that index, did about it. Every
 * number is read out of the sentence quoted next to it. Refuses sources that don't say it.
 */
import { htmlToText } from "@first-print/core/extract-html";
import { sentence } from "./market-evidence";
import type { Page, Paper, Quote } from "./storm-bond";

export interface IndexCorrection {
  retrieved_at: string;
  /** The month behind the pension increase whose figure was wrong. */
  index: { name: string; month: string; published: string; correct: string };
  error: { announced: Quote; not_republished: Quote };
  /** The bonds' rule, and that the Treasury repeated it the day the corrected figures came out. */
  bonds: Quote & { released: string; kept: string };
  pensions: {
    increase: Quote & { paid: string; corrected: string };
    /** Who it says must pay what. `date` is the day it was signed. */
    law: Quote;
    /** Only a headline: the site refuses scripts. */
    payment: {
      date: string;
      source_url: string;
      headline: string;
      read_with: string;
      people: string;
    };
  };
}

export interface IndexCorrectionSources {
  /** The Treasury's statement, the law, and the report to Congress that gives both increases. */
  statement: Page;
  law: Page;
  report: Page;
  /** The budget office's bulletin, with the index as published and as it should have been. */
  bulletin: Paper;
}

const PAYMENT = {
  date: "2001-07-12",
  source_url: "https://www.ssa.gov/news/en/press/releases/2001-07-12.html",
  headline:
    "Social Security Administration to Issue One-Time Payments to Approximately 50 Million Beneficiaries",
  read_with:
    "The headline, as a web search lists it. ssa.gov answers scripted downloads with 403, so `pnpm fetch:evidence` doesn't read this page.",
};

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

/** "September 28, 2000", or with the month cut short as in "Dec. 21, 2000", as 2000-09-28. */
function day(text: string, before: RegExp): string {
  const [, month, date, year] =
    new RegExp(`${before.source}\\s*([A-Z][a-z]+)\\.? (\\d{1,2}), (\\d{4})`).exec(text) ?? [];
  const m = month ? MONTHS.findIndex((name) => name.startsWith(month)) + 1 : 0;
  if (!m || !date) throw new Error(`no date follows ${before.source}`);
  return `${year}-${String(m).padStart(2, "0")}-${date.padStart(2, "0")}`;
}

/** One index in each month of 1999, as published and as it should have been. */
function months(bulletin: string): Array<{ month: string; published: string; correct: string }> {
  return MONTHS.map((month) => {
    const row = new RegExp(
      `${month}\\s+(\\d{3}\\.\\d)\\s+(\\d{3}\\.\\d)\\s+\\d{3}\\.\\d\\s+\\d{3}\\.\\d`,
    ).exec(bulletin);
    if (!row) throw new Error(`the bulletin's table has no ${month}`);
    return { month, published: row[1]!, correct: row[2]! };
  });
}

export function toIndexCorrection(s: IndexCorrectionSources, retrievedAt: string): IndexCorrection {
  const bulletin = s.bulletin.text.replace(/\s+/g, " ");
  const written = day(bulletin, /^/);
  const quoted = (start: string): Quote => ({
    source_url: s.bulletin.url,
    date: written,
    sha256: s.bulletin.sha256,
    quote: sentence(bulletin, start),
  });
  // The increase rests on the average of the third quarter.
  const wrong = months(bulletin).filter(
    (m) =>
      MONTHS.indexOf(m.month) >= 6 && MONTHS.indexOf(m.month) <= 8 && m.published !== m.correct,
  );
  if (wrong.length !== 1)
    throw new Error(`expected one wrong month in the third quarter of 1999, not ${wrong.length}`);
  const [{ month, published, correct }] = wrong as [(typeof wrong)[number]];

  const statement = htmlToText(s.statement.html);
  const law = htmlToText(s.law.html);
  const increase = sentence(htmlToText(s.report.html), "Originally computed as");
  const [, paid, corrected] =
    /^Originally computed as (\d\.\d%), .* payable in January 2000 was corrected to (\d\.\d%) under P\.L\. 106-554\.$/.exec(
      increase,
    ) ?? [];
  if (!paid || !corrected) throw new Error(`"${increase}" doesn't give both increases`);
  if (!/\bPublic Law 106-554\b/.test(law)) throw new Error("this isn't Public Law 106-554");
  const people = /Approximately (\d+) Million Beneficiaries$/.exec(PAYMENT.headline)?.[1];

  return {
    retrieved_at: retrievedAt,
    index: {
      name: "CPI-W",
      month: `1999-${String(MONTHS.indexOf(month) + 1).padStart(2, "0")}`,
      published,
      correct,
    },
    error: {
      announced: quoted("On September 27, 2000, the Bureau of Labor Statistics (BLS) announced"),
      not_republished: quoted(
        "However, it did not publish revisions to data for the January to December 1999 period",
      ),
    },
    bonds: {
      source_url: s.statement.url,
      date: day(statement, /FOR IMMEDIATE RELEASE/),
      quote: sentence(
        statement,
        "According to the regulations governing both marketable inflation-indexed securities",
      ),
      released: sentence(statement, "The Bureau of Labor Statistics today released"),
      kept: sentence(statement, "Thus, pursuant to these regulations,"),
    },
    pensions: {
      increase: { source_url: s.report.url, quote: increase, paid, corrected },
      law: {
        source_url: s.law.url,
        date: day(law, /NOTE:/),
        quote: sentence(law, "the Director shall direct the head of the Federal agency"),
      },
      payment: { ...PAYMENT, people: `${people} million` },
    },
  };
}
