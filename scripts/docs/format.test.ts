import { describe, expect, it } from "vitest";
import type { MarketRecord } from "@first-print/chain";
import { answer, duration, formatValue, outcome, policy, xlm } from "./format";

const market = (state: string, ans: string): MarketRecord => ({
  name: "m",
  id: 0,
  question: "q",
  series: "US_REAL_GDP_SAAR",
  period: 20263,
  policy: "FirstPrint",
  cmp: "Gt",
  threshold: "40",
  betting_closes_at: 0,
  resolve_by: 0,
  create_tx: "",
  bets: [],
  claims: [],
  settle: { state, answer: ans },
});

describe("formatting", () => {
  it("formats scaled values with their unit", () => {
    expect(formatValue("US_REAL_GDP_SAAR", "43")).toBe("4.3%");
    expect(formatValue("US_REAL_GDP_SAAR", "-3")).toBe("-0.3%");
    expect(formatValue("US_PAYEMS_CHG", "-13")).toBe("-13K");
    expect(formatValue("NYC_HIGH_TEMP_F", "-3")).toBe("-3°F");
    expect(formatValue("NHC_LANDFALL_MB", "920")).toBe("920 mb");
    expect(() => formatValue("NOPE", "1")).toThrow(/unknown series/);
  });

  it("formats stroops and durations", () => {
    expect(xlm("100000000")).toBe("10");
    expect(xlm("13239")).toBe("0.0013239");
    expect(duration(30)).toBe("30 s");
    expect(duration(3600)).toBe("1 h");
    expect(duration(172800)).toBe("2 d");
  });

  it("reads the settle record the watcher stores", () => {
    const no = market(
      '{"tag":"Resolved","values":[{"tag":"No"}]}',
      '{"tag":"Answered","values":[{"tag":"Ready","values":["34","ADV","1793277000"]}]}',
    );
    expect(outcome(no)).toBe("NO");
    expect(answer(no)).toBe("ADV 3.4%");
    const voided = market('{"tag":"Void"}', '{"tag":"Answered","values":[{"tag":"Pending"}]}');
    expect(outcome(voided)).toBe("VOID");
    expect(answer(voided)).toBe("Pending");
    expect(policy("AsOf(1797800000)")).toBe("AsOf(2026-12-20 20:53 UTC)");
    expect(policy("Label(THIRD)")).toBe("Label(THIRD)");
  });
});
