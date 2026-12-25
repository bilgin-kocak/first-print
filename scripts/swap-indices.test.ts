import { describe, expect, it } from "vitest";
import { type SwapSources, toSwapIndices } from "./swap-indices";

const row = (code: string, name: string) =>
  `<Row><Value><SimpleValue>${code}</SimpleValue></Value><Value><SimpleValue>FpML</SimpleValue></Value><Value><SimpleValue>${name}</SimpleValue></Value></Row>`;
const list = (...rows: string[]) =>
  `<doc:paragraph>Based on
     Annex A</doc:paragraph><Version>2-3</Version>${rows.join("\n")}`;
const pair = [
  row("EUR-EXT-CPI", "EUR - Excluding Tobacco-Non-revised Consumer Price Index"),
  row("EUR-EXT-R-CPI", "EUR - Excluding Tobacco-Revised Consumer Price Index."),
];
const quote =
  "ISDA members have expressed uncertainty as to what methodology to apply, given that the October Level will not be published by BLS.";
const sources: SwapSources = {
  list: {
    url: "list",
    xml: list(
      ...pair,
      row("USA-CPI-U", "USA - Non-revised Consumer Price Index"),
      row("PLAIN", "An index whose name doesn't say"),
    ),
  },
  note: {
    url: "note",
    sha256: "ab",
    text: `ISDA 1\nNovember 25, 2025   Market Practice Note\nBackground. ${quote} Next.`,
  },
};

describe("toSwapIndices", () => {
  it("counts the names that say which version, and pairs the indices that have both", () => {
    const s = toSwapIndices(sources, "2026-12-24T00:00:00Z");
    expect(s.list).toEqual({
      source_url: "list",
      version: "2-3",
      based_on: "Based on Annex A",
      indices: 4,
      name_a_version: 3,
    });
    expect(s.both).toEqual([
      {
        non_revised: {
          code: "EUR-EXT-CPI",
          name: "EUR - Excluding Tobacco-Non-revised Consumer Price Index",
        },
        revised: {
          code: "EUR-EXT-R-CPI",
          name: "EUR - Excluding Tobacco-Revised Consumer Price Index",
        },
      },
    ]);
    expect(s.missing_month).toEqual({
      source_url: "note",
      sha256: "ab",
      date: "2025-11-25",
      quote,
    });
  });

  it("refuses documents that don't say it", () => {
    const with_ = (xml: string) => () =>
      toSwapIndices({ ...sources, list: { url: "list", xml } }, "");
    expect(with_("<html>Not found</html>")).toThrow(/isn't FpML's list/);
    expect(with_(list(pair[0]!))).toThrow(/both a revised and a non-revised/);
    expect(with_(list("<Row></Row>"))).toThrow(/without a code or a name/);
    const note = (text: string) => () =>
      toSwapIndices({ ...sources, note: { ...sources.note, text } }, "");
    expect(note(quote)).toThrow(/no date/);
    expect(note("November 25, 2025 Market Practice Note. Withdrawn.")).toThrow(/one sentence/);
  });
});
