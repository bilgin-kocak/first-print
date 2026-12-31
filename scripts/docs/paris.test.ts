import { resolve } from "node:path";
import type { AidRecord } from "@first-print/chain";
import { describe, expect, it } from "vitest";
import { readInputs } from "./inputs";
import { aroundTheHigh, betsBlock, eveningsBlock, parisBlock } from "./paris";

const inputs = readInputs(resolve(__dirname, "../.."));
const reports = (day: string) =>
  inputs.parisReports[Object.keys(inputs.parisReports).find((f) => f.includes(day))!]!;

/** A bet with 100 XLM on each number of a day, for 20 °C or more. */
const bet = (period: number, ...outcomes: Array<"Paid" | "Returned">): AidRecord => ({
  id: period % 100,
  name: `paris-${period}`,
  series: "PAR_HIGH_TEMP_C",
  period,
  cmp: "Gte",
  scale: 1,
  people: ["GPEOPLE"],
  fund: "GFUND",
  fallback_at: 0,
  open_tx: "ab".repeat(32),
  parts: ["REPORTS", "RECORD"].map((label, n) => ({
    on: [`Label(${label})`],
    threshold: "200",
    amount: "1000000000",
    ...(outcomes[n] && { decided: { outcome: outcomes[n], tx: `${n}c`.repeat(32) } }),
  })),
});
const settled = [bet(20260406, "Paid", "Returned"), bet(20260415, "Paid", "Returned")];
const withBets = (aids: AidRecord[]) => ({ ...inputs, days: { ...inputs.days!, aids } });

const rowsOf = (block: string) =>
  block
    .split("\n")
    .filter((l) => l.startsWith("| "))
    .slice(1);

describe("two evenings in Paris", () => {
  it("finds the jump in the airport's own reports", () => {
    const around = aroundTheHigh(reports("20260415"), 20260415);
    expect(around.map((r) => [r.at, r.degrees])).toEqual([
      ["20:30", 17],
      ["21:00", 16],
      ["21:30", 22],
      ["22:00", 16],
      ["22:30", 16],
      ["23:00", 16],
    ]);
    expect(around[2]!.text).toMatch(/^LFPG 151930Z /);
    expect(() => aroundTheHigh(reports("20260415"), 20260416)).toThrow(/isn't the report of/);
  });

  it("opens the README with one evening and a bet on each day, by both numbers", () => {
    const block = parisBlock(withBets(settled));
    expect(block).toContain(
      "On Apr 15, 2026 Paris's main airport reported 16 °C at 21:00, **22 °C** at 21:30, and 16 °C again at 22:00.",
    );
    expect(block).toContain("[paid on 22 °C](https://polymarket.com/event/");
    expect(block).toContain("shows a volume of $590,527 for that day's high");
    expect(block).toContain("The service's official record for the day says **18.9 °C**");
    expect(block).toMatch(
      /One trader \[made \$21,398 with a \$119 bet\]\(https:\/\/www\.gpb\.org\//,
    );
    expect(block).toContain("A complaint about “possible tampering” with the weather service's");
    expect(block).toMatch(
      /On Apr 6, 2026 Polymarket had \[paid on 21 °C\]\(.*\), and the record says 17\.8 °C/,
    );
    expect(block).toContain("with 100 XLM on each");
    expect(block).toContain("attested-only");
    const [april6, april15, ...rest] = rowsOf(block);
    expect(april6).toMatch(
      /^\| Apr 6, 2026 \| 21 °C: \*\*YES\*\*, paid 100 XLM \| 17\.8 °C: \*\*NO\*\*, 100 XLM went back \| \[`0c0c.*\), \[`1c1c.*\) \|$/,
    );
    expect(april15).toMatch(/^\| Apr 15, 2026 \| 22 °C: .* \| 18\.9 °C: /);
    expect(rest).toEqual([]);
  });

  it("names the transaction once if it decided both numbers", () => {
    const together = structuredClone(settled);
    for (const { parts } of together) parts[1]!.decided!.tx = parts[0]!.decided!.tx;
    const [april6] = rowsOf(parisBlock(withBets(together)));
    expect(april6).toMatch(/went back \| \[`0c0c[^,]*\) \|$/);
  });

  it("doesn't say that a bet was settled before it was", () => {
    const one = /isn't one settled bet on each evening/;
    expect(() => parisBlock({ ...inputs, days: undefined })).toThrow(one);
    expect(() => parisBlock(withBets([]))).toThrow(one);
    expect(() => parisBlock(withBets(settled.slice(1)))).toThrow(one);
    expect(() => parisBlock(withBets([settled[0]!, bet(20260415, "Paid")]))).toThrow(one);
    const otherLine = structuredClone(settled);
    otherLine[1]!.parts[1]!.threshold = "210";
    expect(() => parisBlock(withBets(otherLine))).toThrow(one);
  });

  it("refuses evidence that doesn't fit the documents", () => {
    const { polymarket } = inputs.paris;
    const days = polymarket.days.map((d) => ({ ...d, paid: d.paid - 1 }));
    const other = { ...inputs, paris: { ...inputs.paris, polymarket: { ...polymarket, days } } };
    expect(() => eveningsBlock(other)).toThrow("Polymarket paid on 20 °C, not on the airport's");
    expect(() => eveningsBlock({ ...inputs, parisNumbers: [] })).toThrow(
      "no document for REPORTS of 20260406",
    );
  });

  it("gives the evidence: the reports, what was paid, the rule, the press and all other days", () => {
    const block = eveningsBlock(inputs);
    expect(rowsOf(block)).toHaveLength(12 + 1 + 2);
    expect(block).toContain("| Apr 6, 2026, 19:00 | **21 °C** | `LFPG 061700Z ");
    expect(block).toContain(`“${inputs.paris.polymarket.sentence}”`);
    for (const p of inputs.paris.press) expect(block).toContain(`“${p.quote}”`);
    expect(block).toContain("With the reports cut the same way, 654 days from Jan 1, 2025 to");
    expect(block).toContain("On 111 the record rounds to the next degree");
    expect(block).toContain("the two give the same degree on 509 of 644 days. On 11 days, the two");
    const far = inputs.paris.compared.calendar.further_apart.map((d) => d.period);
    for (const d of inputs.paris.polymarket.days) expect(far).toContain(d.period);
  });

  it("lists the bets for the deployments", () => {
    expect(betsBlock(withBets([]))).toBe("No bets on Paris yet.");
    const rows = rowsOf(betsBlock(withBets([settled[0]!, bet(20260415, "Paid")])));
    expect(rows).toHaveLength(4);
    expect(rows[0]).toMatch(
      /^\| Apr 6, 2026 \| `Label\(REPORTS\)` \| 20 °C or more \| \*\*YES\*\*, paid 100 XLM \| \[`abab.* \| \[`0c0c/,
    );
    expect(rows[3]).toMatch(
      /^\| Apr 15, 2026 \| `Label\(RECORD\)` \| 20 °C or more \| waits \| .* \| not yet \|$/,
    );
  });
});
