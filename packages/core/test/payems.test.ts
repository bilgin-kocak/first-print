import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { alfredPayemsUrl, blsReleaseTime, checkPayemsLabel, extractPayemsChange } from "../src";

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
  const good = "observation_date,PAYEMS_20250801\n2025-05-01,159452\n2025-06-01,159466\n2025-07-01,159539\n";
  it.each([
    ["another series", good.replace("PAYEMS_", "PAYNSA_"), /unexpected header/],
    ["Windows line endings", good.replace(/\n/g, "\r\n"), /carriage returns/],
    ["a gap between months", good.replace("2025-06-01,159466\n", ""), /not consecutive/],
    ["a missing level", good.replace("159466", "."), /missing/],
    ["a stray row", `${good}note,1\n`, /unexpected row/],
    ["a decimal level", good.replace("159466", "159466.5"), /unexpected row/],
  ])("%s", (_name, text, reason) => {
    const ex = extractPayemsChange(text, 202506);
    expect(ex.ok).toBe(false);
    expect(!ex.ok && ex.reason).toMatch(reason);
  });

  it("a month that isn't there, or has no month before it", () => {
    expect(extractPayemsChange(good, 202508)).toMatchObject({ ok: false, reason: expect.stringMatching(/not in this vintage/) });
    expect(extractPayemsChange(good, 202505)).toMatchObject({ ok: false, reason: expect.stringMatching(/month before/) });
    expect(extractPayemsChange(good, 202513)).toMatchObject({ ok: false, reason: expect.stringMatching(/bad period/) });
  });

  it("a label that doesn't fit the vintage", () => {
    expect(checkPayemsLabel("FIRST", 1)).toMatch(/doesn't fit/);
    expect(checkPayemsLabel("BENCH", 2)).toMatch(/doesn't fit/);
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
    expect(() => blsReleaseTime("2025/07/03")).toThrow();
  });

  it("builds the ALFRED URL the fixtures came from", () => {
    const index = JSON.parse(readFileSync(join(dir, "index.json"), "utf8")) as { entries: Array<{ url: string; vintage: string }> };
    for (const e of index.entries) expect(e.url).toBe(alfredPayemsUrl(e.vintage, "2025-05-01"));
  });
});
