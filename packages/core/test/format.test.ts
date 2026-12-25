import { describe, expect, it } from "vitest";
import { billions, millions, percent, scaled, trillions, xlm } from "../src";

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

describe("large amounts", () => {
  it("are shortened to one or two decimals", () => {
    expect(millions(14_603_540)).toBe("14.6 million");
    expect(billions(268_528_576_723)).toBe("268.5 billion");
    expect(trillions("2190536")).toBe("$2.19 trillion");
  });
});

describe("percent", () => {
  it("rounds down, so that a part never reads as the whole", () => {
    expect(percent(9_996, 10_000)).toBe("99.9%");
    expect(percent(1, 3)).toBe("33.3%");
    expect(percent(5, 5)).toBe("100.0%");
    expect(percent(0, 7)).toBe("0.0%");
  });
});
