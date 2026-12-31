import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { parisLastReport, parisMidnight, readParisRecord, readParisReports } from "../src";

const APRIL_6 = 20260406;
const APRIL_15 = 20260415;
const file = (name: string) => readFileSync(join(__dirname, "../../../fixtures/paris", name));
const reports = (period: number) => file(`LFPG-${period}.csv`).toString("utf8");
const record = gunzipSync(file("Q_95_latest-2025-2026_RR-T-Vent.csv.gz")).toString("utf8");
const at = (iso: string) => Date.parse(iso) / 1000;

describe("Paris on the two evenings of April 2026", () => {
  it.each([
    [APRIL_6, 210n, 178n],
    [APRIL_15, 220n, 189n],
  ])("has two highest temperatures on %i", (period, reported, recorded) => {
    expect(readParisReports(reports(period), period)).toMatchObject({
      ok: true,
      extractor: "metar-daily-high/1",
      label: "REPORTS",
      value: reported,
    });
    expect(readParisRecord(record, period)).toMatchObject({
      ok: true,
      extractor: "meteofrance-daily-high/1",
      label: "RECORD",
      value: recorded,
    });
  });

  it("had one report out of line, between two of 16 °C", () => {
    const x = readParisReports(reports(APRIL_15), APRIL_15);
    if (!x.ok) throw new Error(x.reason);
    const lines = x.document.split("\n");
    expect(lines).toHaveLength(48);
    const [before, spike, after] = lines.slice(42, 45);
    expect(before).toMatch(/^LFPG 151900Z .* 16\//);
    expect(spike).toBe("LFPG 151930Z 21008KT 9999 FEW035 BKN076 22/11 Q1020 NOSIG");
    expect(after).toMatch(/^LFPG 152000Z .* 16\//);
  });

  it("keeps the station's line with the names of its columns", () => {
    const x = readParisRecord(record, APRIL_15);
    if (!x.ok) throw new Error(x.reason);
    const [names, line, ...more] = x.document.split("\n");
    expect(names).toMatch(/^NUM_POSTE;NOM_USUEL;.*;TX;QTX;HTX;/);
    expect(line).toMatch(/^95527001;ROISSY;.*;20260415;.*;18\.9;1;1619;/);
    expect(more).toEqual([]);
  });
});

describe("a day in Paris", () => {
  it("begins two hours before the one in UTC in summer, and one hour in winter", () => {
    expect(parisMidnight(APRIL_15)).toBe(at("2026-04-14T22:00:00Z"));
    expect(parisMidnight(20261231)).toBe(at("2026-12-30T23:00:00Z"));
    expect(parisLastReport(APRIL_15)).toBe(at("2026-04-15T21:30:00Z"));
    expect(() => parisMidnight(20260431)).toThrow("bad daily period 20260431");
  });
});

describe("the airport's reports are refused", () => {
  const day = reports(APRIL_15);
  const lines = day.trimEnd().split("\n");
  const changed = (from: string, to: string) => {
    expect(day.split(from)).toHaveLength(2);
    return day.replace(from, to);
  };

  it.each([
    ["when one is missing", lines.toSpliced(20, 1).join("\n"), /the day has 47 reports, not 48/],
    ["when there is one too many", [...lines, lines[48]].join("\n"), /the day has 49 reports/],
    ["of another day", reports(APRIL_6), /isn't the report of 2026-04-14T22:00:00Z/],
    ["in another order", [lines[0], lines[2], lines[1], ...lines.slice(3)].join("\n"), /isn't the/],
    ["without a temperature", changed("22/11 Q1020", "/////// Q1020"), /give one temperature/],
    [
      "with two temperatures",
      changed("NOSIG\nLFPG,2026-04-15 20:00", "18/11 Q1020\nLFPG,2026-04-15 20:00"),
      /give one temperature/,
    ],
    ["in another form", day.replace("station,valid,metar", "station,valid,tmpc"), /not a list/],
    ["when there is none", "", /not a list/],
  ])("%s", (_when, csv, reason) => {
    expect(readParisReports(csv, APRIL_15)).toEqual({
      ok: false,
      reason: expect.stringMatching(reason),
    });
  });

  it("but frost is read", () => {
    const frost = day.replaceAll(/ \d{2}\/(\d{2}|M\d{2}) Q/g, " M03/M05 Q");
    expect(readParisReports(frost, APRIL_15)).toMatchObject({ ok: true, value: -30n });
  });
});

describe("the climate record is refused", () => {
  const [names, ...lines] = record.split("\n");
  const line = lines.find((l) => l.startsWith("95527001;") && l.includes(";20260415;"))!;
  const table = (...rows: string[]) => [names, ...rows, ""].join("\n");

  it("unless the day is there once", () => {
    const refused = { ok: false, reason: "the table doesn't have one line for 20260415" };
    expect(readParisRecord(table(), APRIL_15)).toEqual(refused);
    expect(readParisRecord(table(line, line), APRIL_15)).toEqual(refused);
    expect(readParisRecord(table(line.replace("95527001", "95088001")), APRIL_15)).toEqual(refused);
    expect(readParisRecord("", APRIL_15)).toEqual(refused);
  });

  it.each([
    ["has not been checked yet", ";18.9;1;", ";18.9;9;", "no checked maximum for 20260415"],
    ["is doubtful", ";18.9;1;", ";18.9;2;", "no checked maximum for 20260415"],
    ["is missing", ";18.9;1;", ";;;", "no checked maximum for 20260415"],
    ["isn't a number with one decimal", ";18.9;1;", ";19;1;", "no checked maximum for 20260415"],
    [
      "was changed alone",
      ";18.9;1;",
      ";22.0;1;",
      "the maximum of 20260415 doesn't fit the minimum and their distance",
    ],
    [
      "has no checked minimum",
      ";8.0;1;",
      ";8.0;9;",
      "the maximum of 20260415 doesn't fit the minimum and their distance",
    ],
  ])("when the maximum %s", (_when, from, to, reason) => {
    expect(line.split(from)).toHaveLength(2);
    expect(readParisRecord(table(line.replace(from, to)), APRIL_15)).toEqual({ ok: false, reason });
  });

  it("but frost is read", () => {
    const frost = line
      .replace(";8.0;1;", ";-9.1;1;")
      .replace(";18.9;1;", ";-0.4;1;")
      .replace(";10.9;1;", ";8.7;1;");
    expect(readParisRecord(table(frost), APRIL_15)).toMatchObject({ ok: true, value: -4n });
  });
});
