import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  alfredPayemsUrl,
  blsReleaseTime,
  checkPayemsLabel,
  checkPayemsRelease,
  dayBefore,
  extractPayemsChange,
} from "../src";

const dir = join(__dirname, "../../../fixtures/labor");
const csv = (vintage: string) => readFileSync(join(dir, `payems-${vintage}.csv`), "utf8");
const iso = (s: number) => new Date(s * 1000).toISOString();

describe("extractPayemsChange on the committed ALFRED vintages", () => {
  it.each([
    ["2025-07-03", 147n, 0, "FIRST"],
    ["2025-08-01", 14n, 1, "REV1"],
    ["2025-09-05", -13n, 2, "REV2"],
    ["2026-02-11", -20n, 7, "BENCH"],
  ])("%s: June 2025 change %s", (vintage, value, monthsAfter, label) => {
    const ex = extractPayemsChange(csv(vintage), 202506);
    expect(ex).toMatchObject({ ok: true, vintage, value, monthsAfter });
    expect(checkPayemsLabel(label, monthsAfter)).toBeUndefined();
  });
});

describe("extractPayemsChange refuses", () => {
  const good =
    "observation_date,PAYEMS_20250801\n2025-05-01,159452\n2025-06-01,159466\n2025-07-01,159539\n";
  it.each([
    ["another series", good.replace("PAYEMS_", "PAYNSA_"), /unexpected header/],
    ["an empty file", "", /unexpected header ""/],
    ["a header with more in front", `x${good}`, /unexpected header/],
    ["a header with more behind", good.replace("0801", "08010"), /unexpected header/],
    ["Windows line endings", good.replace(/\n/g, "\r\n"), /carriage returns/],
    ["a gap between months", good.replace("2025-06-01,159466\n", ""), /not consecutive/],
    ["a missing level", good.replace("159466", "."), /level for 202506/],
    ["no level for the month before", good.replace("159452", "."), /level for 202506/],
    ["a stray row", `${good}note,1\n`, /unexpected row/],
    ["a row with more in front", good.replace("2025-06", "12025-06"), /unexpected row/],
    ["a decimal level", good.replace("159466", "159466.5"), /unexpected row/],
  ])("%s", (_name, text, reason) => {
    const ex = extractPayemsChange(text, 202506);
    expect(ex.ok).toBe(false);
    expect(!ex.ok && ex.reason).toMatch(reason);
  });

  it("a month that isn't there, or has no month before it", () => {
    expect(extractPayemsChange(good, 202508)).toMatchObject({
      ok: false,
      reason: expect.stringMatching(/not in this vintage/),
    });
    expect(extractPayemsChange(good, 202505)).toMatchObject({
      ok: false,
      reason: expect.stringMatching(/month before/),
    });
    for (const period of [202500, 202513, 202506.5])
      expect(extractPayemsChange(good, period)).toEqual({
        ok: false,
        reason: `bad period ${period}`,
      });
  });

  it("no January or December, the two ends of the months it knows", () => {
    const turn =
      "observation_date,PAYEMS_20260206\n2025-11-01,100\n2025-12-01,103\n2026-01-01,101\n";
    expect(extractPayemsChange(turn, 202512)).toMatchObject({ ok: true, value: 3n });
    expect(extractPayemsChange(turn, 202601)).toMatchObject({ ok: true, value: -2n });
  });

  it("a label that doesn't fit the vintage", () => {
    const fits = { FIRST: [0], REV1: [1], REV2: [2], BENCH: [3, 4, 5] };
    for (const [label, months] of Object.entries(fits))
      expect([0, 1, 2, 3, 4, 5].filter((n) => !checkPayemsLabel(label, n))).toEqual(months);
    expect(checkPayemsLabel("BENCH", 2)).toMatch(/doesn't fit a vintage with 2 later/);
    expect(checkPayemsLabel("REV3", 3)).toMatch(/unknown label/);
  });
});

describe("blsReleaseTime", () => {
  it("is 08:30 New York time across daylight saving changes", () => {
    expect(iso(blsReleaseTime("2025-07-03"))).toBe("2025-07-03T12:30:00.000Z");
    expect(iso(blsReleaseTime("2026-02-11"))).toBe("2026-02-11T13:30:00.000Z");
    expect(iso(blsReleaseTime("2025-03-07"))).toBe("2025-03-07T13:30:00.000Z");
    expect(iso(blsReleaseTime("2025-03-10"))).toBe("2025-03-10T12:30:00.000Z");
    expect(iso(blsReleaseTime("2025-10-31"))).toBe("2025-10-31T12:30:00.000Z");
    expect(iso(blsReleaseTime("2025-11-03"))).toBe("2025-11-03T13:30:00.000Z");
  });

  it.each(["2025/07/03", "12025-07-03", "2025-07-033", "2025-02-29", ""])("refuses %j", (date) => {
    expect(() => blsReleaseTime(date)).toThrow(`bad date ${date}`);
  });

  it("builds the ALFRED URL the fixtures came from", () => {
    const index = JSON.parse(readFileSync(join(dir, "index.json"), "utf8")) as {
      entries: Array<{ url: string; vintage: string }>;
    };
    for (const e of index.entries) expect(e.url).toBe(alfredPayemsUrl(e.vintage, "2025-05-01"));
  });
});

describe("the day a version came out", () => {
  const file = (day: string, months: number) =>
    [
      `observation_date,PAYEMS_${day.replaceAll("-", "")}`,
      ...Array.from({ length: months }, (_, i) => {
        const month = new Date(Date.UTC(2025, 4 + i, 1)).toISOString().slice(0, 10);
        return `${month},${159000 + i}`;
      }),
      "",
    ].join("\n");

  it("is the one on which the archive got a month more", () => {
    expect(
      checkPayemsRelease("REV1", file("2025-08-01", 3), file("2025-07-31", 2)),
    ).toBeUndefined();
    expect(checkPayemsRelease("REV1", file("2025-08-08", 3), file("2025-08-07", 3))).toBe(
      "nothing new came out on 2025-08-08",
    );
    expect(checkPayemsRelease("REV1", file("2025-08-01", 3), file("2025-07-31", 1))).toBe(
      "nothing new came out on 2025-08-01",
    );
  });

  it("is only shown by the file of the day before", () => {
    expect(checkPayemsRelease("REV1", file("2025-08-01", 3), file("2025-07-30", 2))).toBe(
      "2025-07-30 isn't the day before 2025-08-01",
    );
    expect(checkPayemsRelease("REV1", "", file("2025-07-31", 2))).toMatch(/unexpected header/);
    expect(checkPayemsRelease("REV1", file("2025-08-01", 3), "")).toMatch(/unexpected header/);
  });

  it("is, for a benchmark, the first February after the revisions", () => {
    const check = (day: string, months: number) =>
      checkPayemsRelease("BENCH", file(day, months), file(dayBefore(day), months - 1));
    expect(check("2026-02-11", 9)).toBeUndefined();
    const other = /isn't the first benchmark after the revisions/;
    expect(check("2026-01-09", 8)).toMatch(other);
    expect(check("2027-02-05", 21)).toMatch(other);
    // A month from December waits for the February after its revisions, 14 months on.
    expect(check("2026-02-11", 16)).toBeUndefined();
    expect(check("2026-02-11", 17)).toMatch(other);
  });

  it("the day before, over a month and a year", () => {
    expect(dayBefore("2026-01-01")).toBe("2025-12-31");
    expect(dayBefore("2028-03-01")).toBe("2028-02-29");
  });
});
