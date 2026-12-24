import { describe, expect, it } from "vitest";
import { setFigures } from "../src/components/Plates";
import { hashPrint } from "../src/hash-print";
import { sha256Hex } from "../src/hash";
import { flipOneByte } from "../src/tamper";
import { fixturePdf } from "./helpers";

describe("hashPrint", () => {
  it("draws the same pattern for the same file and another one when a single byte changes", async () => {
    const pdf = fixturePdf("gdp3q26-2nd.pdf");
    const hash = await sha256Hex(pdf.slice());
    const lines = hashPrint(hash);
    expect(hashPrint(hash.toUpperCase())).toEqual(lines);
    expect(hashPrint(await sha256Hex(flipOneByte(pdf.slice())))).not.toEqual(lines);
  });

  it("stays inside its circle, whatever the bytes", () => {
    for (const byte of ["00", "7f", "80", "ff"]) {
      const lines = hashPrint(byte.repeat(32));
      expect(lines.length).toBeGreaterThan(20);
      for (const line of lines) {
        for (let i = 0; i < line.length; i += 2) expect(Math.hypot(line[i]!, line[i + 1]!)).toBeLessThanOrEqual(1);
      }
    }
  });

  it("refuses anything that isn't a SHA-256", () => {
    expect(() => hashPrint("")).toThrow(/not a SHA-256/);
    expect(() => hashPrint("ab".repeat(31))).toThrow(/not a SHA-256/);
    expect(() => hashPrint("zz".repeat(32))).toThrow(/not a SHA-256/);
  });
});

describe("setFigures", () => {
  it("sets a value side by side and gives up on a character it has no outline for", () => {
    const set = setFigures("-13.4%")!;
    expect(set.marks).toHaveLength(6);
    expect(set.marks.map((m) => m.x)).toEqual([...set.marks.map((m) => m.x)].sort((a, b) => a - b));
    expect(set.box[2]).toBeGreaterThan(set.box[0]);
    expect(setFigures("4.3 %")).toBeUndefined();
    expect(setFigures("")).toBeUndefined();
  });
});
