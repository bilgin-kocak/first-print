import { describe, expect, it } from "vitest";
import { iowaAnswers, iowaReport } from "../src/iowa";

const NAME = "202612310623-KOKX-CDUS41-CLINYC";

describe("a report in Iowa's archive", () => {
  it("is recorded under one address and asked for at another", () => {
    const recorded = `https://mesonet.agron.iastate.edu/api/1/nwstext/${NAME}`;
    expect(iowaReport(NAME)).toBe(recorded);
    expect(iowaAnswers(recorded)).toBe(`https://iem.weather.im/api/1/nwstext/${NAME}`);
  });

  it("is the only kind of address that this changes", () => {
    for (const url of [
      "https://mesonet.agron.iastate.edu/cgi-bin/afos/retrieve.py?pil=CLINYC",
      "https://www.nhc.noaa.gov/data/tcr/EP202015_Patricia.pdf",
    ])
      expect(iowaAnswers(url)).toBe(url);
  });
});
