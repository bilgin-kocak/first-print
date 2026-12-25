import { describe, expect, it } from "vitest";
import { scaled, xlm } from "../src";

describe("scaled", () => {
  it.each([
    [43n, 1, "4.3"],
    [-3n, 1, "-0.3"],
    [0n, 1, "0.0"],
    [-13n, 0, "-13"],
    ["34000000000000", 14, "0.34000000000000"],
  ])("writes %s at scale %i as %s", (value, scale, text) => {
    expect(scaled(value, scale)).toBe(text);
  });
});

describe("xlm", () => {
  it.each([
    ["1200000000", "120"],
    ["13239", "0.0013239"],
    ["0", "0"],
    ["-15000000", "-1.5"],
    ["-1", "-0.0000001"],
    ["-100000000", "-10"],
  ])("writes %s stroops as %s", (stroops, text) => {
    expect(xlm(stroops)).toBe(text);
  });
});
