import { describe, expect, it } from "vitest";
import { type IndexCorrectionSources, toIndexCorrection } from "./index-correction";

const rule =
  "According to the regulations governing both marketable inflation-indexed securities and Savings Bonds, payments are not adjusted if previously reported CPI figures are revised.";
const increase =
  "Originally computed as 2.4%, the cost-of-living adjustment payable in January 2000 was corrected to 2.5% under P.L. 106-554.";
const order =
  "the Director shall direct the head of the Federal agency which administers such program to compensate for the shortfall.";
const page = (url: string, ...paragraphs: string[]) => ({
  url,
  html: paragraphs.map((p) => `<p>${p}</p>`).join(""),
});
const months = [
  ["January", "161.0", "161.0"],
  ["February", "161.1", "161.1"],
  ["March", "161.4", "161.5"],
  ["April", "162.7", "162.8"],
  ["May", "162.8", "162.8"],
  ["June", "162.8", "162.9"],
  ["July", "163.3", "163.3"],
  ["August", "163.8", "163.8"],
  ["September", "164.7", "164.8"],
  ["October", "165.0", "165.1"],
  ["November", "165.1", "165.2"],
  ["December", "165.1", "165.2"],
];
const bulletin = (rows = months) =>
  [
    "January 16, 2001 BULLETIN NO. 01-04 2. Background. On September 27, 2000, the Bureau of Labor Statistics (BLS) announced that there was an error in the software.",
    "However, it did not publish revisions to data for the January to\nDecember 1999 period. The corrected series is set forth in Attachment A.",
    `CPI DATA FOR JANUARY TO DECEMBER 1999 ${rows.map((r) => `${r.join("  ")} 168.0 168.1`).join(" ")}`,
  ].join(" ");
const sources: IndexCorrectionSources = {
  statement: page(
    "treasury",
    "FOR IMMEDIATE RELEASE",
    "September 28, 2000",
    "The Bureau of Labor Statistics today released revised index numbers.",
    `${rule} Thus, pursuant to these regulations, Bureau of Public Debt will continue to use the previously reported CPI numbers.`,
  ),
  law: {
    url: "law",
    html: `<pre>\nPublic Law 106-554\n Making &lt;&lt;NOTE: Dec. 21, 2000 - [H.R. 4577]&gt;&gt; appropriations.\n Not later than 60 days after such date, ${order}\n</pre>`,
  },
  report: page("report", `a. ${increase} Social Security`),
  bulletin: { url: "bulletin", sha256: "ab", text: bulletin() },
};

describe("toIndexCorrection", () => {
  it("reads the wrong month, the bonds' rule, both pension increases and the law", () => {
    const c = toIndexCorrection(sources, "2026-12-25T00:00:00Z");
    expect(c.index).toEqual({
      name: "CPI-W",
      month: "1999-09",
      published: "164.7",
      correct: "164.8",
    });
    expect(c.error.announced).toMatchObject({
      source_url: "bulletin",
      sha256: "ab",
      date: "2001-01-16",
    });
    expect(c.bonds).toMatchObject({ source_url: "treasury", date: "2000-09-28", quote: rule });
    expect(c.pensions.increase).toEqual({
      source_url: "report",
      quote: increase,
      paid: "2.4%",
      corrected: "2.5%",
    });
    expect(c.pensions.law).toEqual({ source_url: "law", date: "2000-12-21", quote: order });
    expect(c.pensions.payment).toMatchObject({ people: "50 million", date: "2001-07-12" });
  });

  it("refuses sources that say something else", () => {
    const with_ = (o: Partial<IndexCorrectionSources>) => () =>
      toIndexCorrection({ ...sources, ...o }, "");
    const changed = (month: string, correct: string) => ({
      ...sources.bulletin,
      text: bulletin(months.map((m) => (m[0] === month ? [m[0], m[1]!, correct] : m))),
    });
    expect(with_({ bulletin: changed("July", "163.4") })).toThrow(
      /one wrong month in the third quarter of 1999, not 2/,
    );
    expect(with_({ bulletin: changed("September", "164.7") })).toThrow(/not 0/);
    expect(with_({ bulletin: { ...sources.bulletin, text: bulletin(months.slice(1)) } })).toThrow(
      /has no January/,
    );
    expect(with_({ bulletin: { ...sources.bulletin, text: bulletin().slice(17) } })).toThrow(
      /no date follows/,
    );
    expect(
      with_({ report: page("report", increase.replace("corrected to 2.5%", "left as it was")) }),
    ).toThrow(/doesn't give both increases/);
    expect(
      with_({ law: { ...sources.law, html: sources.law.html.replace("106-554", "106-555") } }),
    ).toThrow(/isn't Public Law 106-554/);
    expect(with_({ statement: page("treasury", "FOR IMMEDIATE RELEASE", "Today", rule) })).toThrow(
      /no date follows|expected one sentence/,
    );
  });
});
