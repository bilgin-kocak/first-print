import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { pdfToPages } from "@first-print/core/extract";
import { repoRoot } from "@first-print/watcher";
import {
  type Bulletin,
  type Compared,
  type Documents,
  type Landfalls,
  type MajorHurricane,
  bestTrack,
  cameAshoreMajor,
  count,
  majorHurricanes,
  readReport,
  sentAround,
  strongest,
  toLandfalls,
} from "./landfalls";
import { daysToReport, firstDated, loadStormIndex } from "./storm-fixtures";

/** An invented storm, with documents laid out as the center's are. */
const anna: MajorHurricane = {
  id: "AL092031",
  name: "Anna",
  kt: 120,
  report: "data/tcr/AL092031_Anna.pdf",
};
const COVER = `NATIONAL HURRICANE CENTER
TROPICAL CYCLONE REPORT
HURRICANE ANNA
(AL092031)
28 August–3 September 2031
Jane Doe
National Hurricane Center
12 March 20321
SATELLITE IMAGE OF HURRICANE ANNA AT LANDFALL
1 First version of 12 March 2032.`;
const TEXT = `Anna had winds of 120 kt (Fig. 2) at 0600 UTC. The landfall pressure of 944 mb is based on
a report of 945.1 mb from the airport.`;
const ROWS = [
  "31 / 0600 28.9 90.0 941 120 minimum pressure",
  "31 / 1130 29.3 90.2 944 115 landfall near\nGrand Isle, Louisiana",
  "1 / 0000 31.0 91.0 985 45 tropical storm",
];
const pagesWith = (rows: readonly string[], text = TEXT, cover = COVER) => [
  cover,
  text,
  `Table 1. Best track for Hurricane Anna.\n${rows.slice(0, 1).join("\n")}`,
  `${rows.slice(1).join("\n")}\nTable 2. Ships that met Hurricane Anna.`,
];
const reportWith = (...pages: Parameters<typeof pagesWith>) =>
  readReport(pagesWith(...pages), bestTrack(pagesWith(...pages), anna), anna);

/** Sent on August 31, 2031, at a time in UTC. The hour that it prints is five less, in Louisiana. */
function bulletin(sent: string, headline: string, mb: number, storm = anna.id): Bulletin {
  const local = `${Number(sent.slice(0, 2)) - 5}${sent.slice(2)} AM CDT`;
  return {
    source_url: `https://example.org/TCUAT4.20310831${sent}.txt`,
    sha256: sent,
    text: [
      "WTNT64 KNHC\r",
      "Hurricane Tropical Cyclone Update",
      `NWS National Hurricane Center Miami FL       ${storm}  `,
      `${local} Sun Aug 31 2031 `,
      "",
      `...${headline}...`,
      "",
      "Life-threatening storm surge along the coast.",
      "",
      `SUMMARY OF ${local}...INFORMATION`,
      "...IN THE SUMMARY, ANNA MAKES LANDFALL...",
      `MINIMUM CENTRAL PRESSURE...${mb} MB...27.82 INCHES `,
    ].join("\n"),
  };
}
const before = bulletin("0900", "ANNA ABOUT TO MAKE LANDFALL", 940);
const first = bulletin("1135", "SURGE RISING...CATEGORY 4 ANNA MAKES LANDFALL\nIN LOUISIANA", 942);
const second = bulletin("1200", "ANNA MADE LANDFALL IN LOUISIANA", 946);
const other = bulletin("1110", "BEN MAKES LANDFALL IN MEXICO", 960, "AL102031");
const source = { source_url: "https://example.org/AL092031_Anna.pdf", sha256: "report" };
const documents = (o: Partial<Documents> = {}): Documents => ({
  report: reportWith(ROWS),
  source,
  bulletins: [second, other, first, before],
  ...o,
});
const SEASONS = { from: 2031, to: 2031 };
const found = (...d: Documents[]) => toLandfalls(d, SEASONS, "2032-04-01T00:00:00Z");

describe("majorHurricanes", () => {
  const listed = (id: string, name: string) =>
    `<li class="hdr">Hurricane ${name}<sup>2</sup> &ndash; <a href="/data/tcr/${id}_${name}.pdf">PDF</a> &ndash; <a href="/gis/best_track/${id.toLowerCase()}_best_track.kmz">KMZ</a></li>`;
  const row = (number: number, name: string, type: string, kt: number | string) =>
    `<tr><td>${number}</td><td>${name}</td><td>${type}</td><td>28 Aug–3 Sep</td><td>${kt}</td>`;
  const lists = [listed("AL082031", "Zed"), listed("AL092031", "Anna")].join("\n");
  const page = `${lists}\n${row(8, "Zed", "HU", 75)}${row(9, "Anna", "MH<b>^</b>", "120<b>^</b>")}`;

  it("reads their highest winds and where their reports are", () => {
    expect(majorHurricanes(page, "AL", 2031)).toEqual([anna]);
  });

  it.each([
    ["a page without any", lists, /can't read the major hurricanes of AL 2031/],
    ["a row it can't read", `${page}${row(10, "Ben", "MH", "?")}`, /can't read the major/],
    [
      "a storm without a report",
      `${page}${row(10, "Ben", "MH", 100)}`,
      /\(AL102031\) has no final/,
    ],
  ])("refuses %s", (_, html, reason) => {
    expect(() => majorHurricanes(html, "AL", 2031)).toThrow(reason);
  });
});

describe("a final report", () => {
  it("gives the rows of its table, and dates the landfalls", () => {
    const { rows, landfalls, date, sentences } = reportWith(ROWS);
    expect(rows.map((r) => [r.day, r.time, r.mb, r.kt, r.place])).toEqual([
      [31, "0600", 941, 120, undefined],
      [31, "1130", 944, 115, "near Grand Isle, Louisiana"],
      [1, "0000", 985, 45, undefined],
    ]);
    expect(landfalls.map((l) => new Date(l.at).toISOString())).toEqual([
      "2031-08-31T11:30:00.000Z",
    ]);
    expect(date).toBe("2032-03-12");
    expect(sentences).toContain(
      "The landfall pressure of 944 mb is based on a report of 945.1 mb from the airport.",
    );
  });

  it("can have a landfall after the last day on its cover", () => {
    const [landfall] = reportWith([
      ...ROWS.slice(0, 1),
      "5/1200 45.0 60.0 950 85 landfall",
    ]).landfalls;
    expect(landfall).toMatchObject({ place: "", at: Date.UTC(2031, 8, 5, 12) });
  });

  it("is on a major hurricane's landfall from 100 knots on", () => {
    const at = (kt: number) => [`31 / 1130 29.3 90.2 944 ${kt} landfall near Grand Isle`];
    const major = (kt: number) => cameAshoreMajor(bestTrack(at(kt), { ...anna, kt }));
    expect([95, 100].map(major)).toEqual([false, true]);
    expect(cameAshoreMajor(bestTrack(["31 / 0600 28.9 90.0 941 120"], anna))).toBe(false);
  });

  it("counts with the landfall at the lowest pressure, of several with the first", () => {
    const landfall = (time: string, mb: number) => `31 / ${time} 29.3 90.2 ${mb} 100 landfall`;
    const [top] = ROWS;
    const at = (...rows: string[]) => strongest(reportWith([top!, ...rows])).time;
    expect(at(landfall("0700", 950), landfall("0900", 944), landfall("1100", 944))).toBe("0900");
    expect(at(landfall("1100", 944), landfall("0900", 944))).toBe("0900");
  });

  it("is refused when its table isn't complete, or it is on another storm", () => {
    expect(() => bestTrack(pagesWith(ROWS.slice(1)), anna)).toThrow(/had 120 kt, .* up to 115 kt/);
    const on = (a: string, b: string) => () => reportWith(ROWS, TEXT, COVER.replace(a, b));
    expect(on("HURRICANE ANNA\n", "HURRICANE BEN\n")).toThrow(/doesn't have the cover/);
    expect(on("AL092031", "AL102031")).toThrow(/doesn't have the cover/);
    expect(on("3 September", "31 September")).toThrow(/"31 September 2031" isn't a date/);
  });

  it("is refused when the month of a landfall isn't clear", () => {
    const landfall = [ROWS[0]!, "10 / 1130 29.3 90.2 944 115 landfall near Grand Isle"];
    expect(() => reportWith(landfall)).toThrow(/can't tell the month of "10 \/ 1130/);
    const long = COVER.replace("28 August–3 September", "28 August–12 October");
    expect(() => reportWith(landfall, TEXT, long)).toThrow(/can't tell the month/);
  });
});

describe("sentAround", () => {
  const at = Date.UTC(2031, 7, 31, 11, 30);

  it("picks the bulletins sent within three hours", () => {
    const files = ["0829", "0830", "1430", "1431"].map((t) => `TCUAT4.20310831${t}.txt`);
    const listing = files.map((f) => `<a href="${f}">${f}</a>`).join("\n");
    expect(sentAround(listing, at)).toEqual(files.slice(1, 3));
  });

  it("refuses a page that isn't a listing", () => {
    expect(() => sentAround("<p>Checking your browser</p>", at)).toThrow(/isn't a listing/);
  });
});

describe("toLandfalls", () => {
  it("compares the first bulletin that reports the landfall with the final report", () => {
    const { storms, left_out, totals } = found(documents());
    expect(storms).toEqual([
      {
        id: "AL092031",
        name: "Anna",
        landfall: { at: "2031-08-31T11:30:00Z", place: "near Grand Isle, Louisiana", wind_kt: 115 },
        first: {
          mb: 942,
          released_at: "2031-08-31T11:35:00Z",
          source_url: "https://example.org/TCUAT4.203108311135.txt",
          sha256: "1135",
          headline: "CATEGORY 4 ANNA MAKES LANDFALL IN LOUISIANA",
          quote: "MINIMUM CENTRAL PRESSURE...942 MB...27.82 INCHES",
        },
        final: {
          mb: 944,
          report_date: "2032-03-12",
          ...source,
          quote: "31 / 1130 29.3 90.2 944 115 landfall near Grand Isle, Louisiana",
          sentence:
            "The landfall pressure of 944 mb is based on a report of 945.1 mb from the airport.",
        },
      },
    ]);
    expect(left_out).toEqual([]);
    expect(totals).toMatchObject({ compared: 1, differ: 1, higher: 1, lower: 0, largest_mb: 2 });
  });

  it("takes a report whose text has no pressure, or one from the time of the storm", () => {
    const sentence = (text: string) =>
      found(documents({ report: reportWith(ROWS, text) })).storms[0]?.final.sentence;
    expect(sentence("Anna made landfall near Grand Isle.")).toBeNull();
    expect(sentence("Operationally, Anna had a landfall pressure of 942 mb.")).toBeNull();
  });

  it("lists the storms in order of time", () => {
    const later = [ROWS[0]!, "31 / 1140 29.3 90.2 944 115 landfall near Venice, Louisiana"];
    const { storms } = found(documents({ report: reportWith(later) }), documents());
    expect(storms.map((s) => s.landfall.at.slice(11, 16))).toEqual(["11:30", "11:40"]);
  });

  const twin = [...ROWS, "31 / 1130 29.3 90.2 945 115 hurricane"];
  const changed = (b: Bulletin, a: string, z: string) => ({ ...b, text: b.text.replace(a, z) });

  it("takes the landfall's row of two for one moment if the text gives its pressure", () => {
    const text = "Anna made landfall near Grand Isle with a minimum pressure of 944 mb.";
    expect(found(documents({ report: reportWith(twin, text) })).storms).toHaveLength(1);
  });

  it.each<[string, Partial<Documents>, RegExp]>([
    [
      "no bulletin reports the landfall",
      { bulletins: [before, bulletin("1135", "ANNA CROSSING THE COAST", 942)] },
      /no bulletin within three hours .* gave 942 mb \(https.*1135\.txt\), the report gives 944 mb/,
    ],
    [
      "a bulletin reports one in its text only",
      { bulletins: [changed(before, "Life-", "Anna made\nlandfall. Life-"), first] },
      /0900\.txt speaks of a landfall/,
    ],
    [
      "the bulletin gives no pressure",
      { bulletins: [changed(first, "942 MB", "NEAR 942 MB")] },
      /1135\.txt doesn't give one central pressure/,
    ],
    [
      "the bulletin gives two pressures",
      { bulletins: [{ ...first, text: `${first.text}\n${first.text.split("\n").at(-1)}` }] },
      /1135\.txt doesn't give one central pressure/,
    ],
    [
      "the bulletin's time doesn't read",
      { bulletins: [changed(first, "Sun Aug", "Mon Aug")] },
      /1135\.txt: the weekday doesn't match its date/,
    ],
    [
      "the bulletin can be on another landfall",
      { report: reportWith([...ROWS, "31 / 1140 29.4 90.2 948 110 landfall near Houma"]) },
      /1135\.txt can be on another landfall/,
    ],
    [
      "the report's text gives another pressure than its table",
      { report: reportWith(ROWS, "Anna made landfall with a minimum pressure of 950 mb.") },
      /text says "made landfall with a minimum pressure of 950 mb", and its table doesn't/,
    ],
    [
      "the table gives two pressures for the moment, and the text none",
      { report: reportWith(twin, "Anna made landfall near Grand Isle.") },
      /gives both 944 and 945 mb for that moment, .* gave 942 mb/,
    ],
  ])("leaves a storm out when %s", (_, o, reason) => {
    const { storms, left_out, totals } = found(documents(), documents(o));
    expect(left_out).toEqual([
      {
        id: "AL092031",
        name: "Anna",
        landfall: storms[0]!.landfall,
        source_url: source.source_url,
        reason: expect.stringMatching(reason) as string,
      },
    ]);
    expect(totals.compared).toBe(1);
  });

  it("stops at bulletins that aren't what they should be", () => {
    const with_ = (...bulletins: Bulletin[]) => found.bind(null, documents({ bulletins }));
    expect(with_(changed(first, "NWS", "The"))).toThrow(/1135\.txt doesn't name one storm/);
    expect(with_(before, other)).toThrow(/no bulletin on Anna after its landfall/);
  });
});

describe("count", () => {
  const changes = (...mb: number[]) =>
    count(mb.map((c) => ({ first: { mb: 940 }, final: { mb: 940 + c } }) as Compared));

  it("counts the differences, and takes their sizes without their signs", () => {
    expect(changes(-1, 0, 12, 3, -4)).toEqual({
      compared: 5,
      differ: 4,
      higher: 2,
      lower: 2,
      median_mb: 3,
      largest_mb: 12,
    });
    expect(changes(0, 1, 2, -7)).toMatchObject({ median_mb: 1.5, largest_mb: 7 });
    expect(changes(0)).toMatchObject({ differ: 0, median_mb: 0, largest_mb: 0 });
  });

  it("refuses to count nothing", () => {
    expect(() => changes()).toThrow(/no landfalls/);
  });
});

describe("fixtures/cases/landfalls.json", () => {
  const read = (path: string) => readFileSync(new URL(`../fixtures/${path}`, import.meta.url));
  const { storms, left_out, totals } = JSON.parse(
    read("cases/landfalls.json").toString("utf8"),
  ) as Landfalls;

  it("has the totals of the storms it lists, each of them once", () => {
    expect(totals).toEqual(count(storms));
    const ids = [...storms, ...left_out].map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it.each(storms)("quotes both figures of $name", ({ id, landfall, first, final }) => {
    expect(first.quote).toContain(`PRESSURE...${first.mb} MB...`);
    expect(first.headline).toContain("LANDFALL");
    expect(final.quote).toContain(` ${final.mb} ${landfall.wind_kt} `);
    expect(final.quote.endsWith(landfall.place)).toBe(true);
    expect(final.source_url).toContain(id);
    if (final.sentence) expect(final.sentence).toMatch(new RegExp(`\\b${final.mb}[ -]mb\\b`));
  });

  /** The highest wind is from the page of the season. */
  it.each([
    { id: "EP202015", name: "Patricia", kt: 185, mb: [920, 932], out: "2016-02-01", days: 101 },
    { id: "AL132025", name: "Melissa", kt: 165, mb: [892, 897], out: "2026-02-25", days: 120 },
  ])(
    "has the figures of $name that fixtures/storms has",
    async ({ id, name, kt, mb, out, days }) => {
      const [update, report] = loadStormIndex(repoRoot()).entries.filter((e) => e.storm === id);
      if (!update || !report) throw new Error(`fixtures/storms doesn't have ${id}`);
      expect([update, report].map((e) => Number(e.value))).toEqual(mb);
      const listed = storms.find((s) => s.id === id);
      expect(listed).toMatchObject({
        first: { mb: mb[0], released_at: update.released_at, sha256: update.sha256 },
        final: { mb: mb[1], report_date: report.released_at.slice(0, 10), sha256: report.sha256 },
      });
      // The same two documents, read again from the copies there.
      const pages = await pdfToPages(new Uint8Array(read(`storms/${report.file}`)));
      // Both reports are updates. Their covers say when the first version came out.
      expect(firstDated(pages[0]!)).toBe(out);
      expect(report.first_dated).toBe(out);
      expect(daysToReport(update, report)).toBe(days);
      expect(firstDated(COVER)).toBeUndefined();
      const storm = { id, name, kt, report: report.file };
      const again = found({
        report: readReport(pages, bestTrack(pages, storm), storm),
        source: { source_url: report.url, sha256: report.sha256 },
        bulletins: [
          {
            source_url: update.url,
            sha256: update.sha256,
            text: read(`storms/${update.file}`).toString("utf8"),
          },
        ],
      });
      expect(again.storms).toEqual([listed]);
    },
  );
});
