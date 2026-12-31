import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { MarketRecord, VintageRecord } from "@first-print/chain";
import { seriesBlock } from "./asking";
import { weatherBlock as deployed } from "./deployments";
import { weatherBlock } from "./evidence";
import { readInputs } from "./inputs";
import { daysBlock } from "./weather";

const inputs = readInputs(resolve(__dirname, "../.."));
const { weather } = inputs;
const rowsOf = (block: string) =>
  block
    .split("\n")
    .filter((l) => l.startsWith("| "))
    .slice(1);

const version = (period: number, label: string, value: string): VintageRecord => ({
  series: "NYC_HIGH_TEMP_F",
  period,
  label,
  attempt: 0,
  value,
  released_at: 1_798_000_000,
  doc_sha256: "ab".repeat(32),
  tier: "AttestedOnly",
  propose_tx: `${period}${label}`,
});
const market = (id: number, period: number, policy: string, settled?: string): MarketRecord => ({
  id,
  name: `nyc-${id}`,
  question: "Will New York be warmer than 44°F?",
  series: "NYC_HIGH_TEMP_F",
  period,
  policy,
  cmp: "Gt",
  threshold: "44",
  betting_closes_at: 1_798_434_000,
  resolve_by: 1_798_693_200,
  create_tx: "c",
  bets: [],
  settle: settled
    ? {
        state: JSON.stringify({ tag: "Resolved", values: [{ tag: settled }] }),
        answer: JSON.stringify({
          tag: "Answered",
          values: [{ tag: "Ready", values: ["44", "EVENING", "1798000000"] }],
        }),
        tx: `settled-${id}`,
      }
    : undefined,
  claims: [],
});
const days = {
  ...inputs.days!,
  vintages: [
    version(20261225, "EVENING", "44"),
    version(20261225, "MORNING", "45"),
    version(20261226, "EVENING", "-3"),
    { ...version(20260704, "CORRECTED", "95"), series: "HOU_HIGH_TEMP_F" },
  ],
  markets: [
    market(5, 20261225, "FirstPrint", "No"),
    market(6, 20261225, "Label(MORNING)", "Yes"),
    market(7, 20261228, "FirstPrint"),
    market(8, 20261228, "Label(MORNING)"),
  ],
};
const cells = (row: string) => row.slice(2, -2).split(" | ");
const tx = (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`;

describe("docs/DEPLOYMENTS.md on New York's days", () => {
  it("lists New York's days, the newest first, with each report and what the market on it paid", () => {
    const rows = rowsOf(daysBlock({ ...inputs, days })).map(cells);
    expect(rows).toEqual([
      [
        "Dec 28, 2026",
        "Warmer than 44°F?",
        "2026-12-28 05:00 UTC",
        "not recorded yet",
        "not recorded yet",
      ],
      ["Dec 26, 2026", "no market", "—", `[-3°F](${tx("20261226EVENING")})`, "not recorded yet"],
      [
        "Dec 25, 2026",
        "Warmer than 44°F?",
        "2026-12-28 05:00 UTC",
        `[44°F](${tx("20261225EVENING")}), **NO** in [\`settled-5…\`](${tx("settled-5")})`,
        `[45°F](${tx("20261225MORNING")}), **YES** in [\`settled-6…\`](${tx("settled-6")})`,
      ],
    ]);
    expect(daysBlock({ ...inputs, days: undefined })).toBe("No weather markets yet.");
  });

  it("says how long new markets open", () => {
    const ended = { ...inputs, days, season: { first: "2026-12-21", last: "2027-02-28" } };
    expect(daysBlock(ended)).toContain("opens the next ones until 2027-02-28.");
  });

  it("leaves out a figure that was thrown out, and says when a report never came", () => {
    const VOID = { state: '{"tag":"Void"}', answer: "{}", tx: "refund" };
    const thrown = { ...version(20261225, "EVENING", "99"), voided_tx: "ruling" };
    const rows = (vintages: VintageRecord[]) =>
      rowsOf(
        daysBlock({
          ...inputs,
          days: {
            ...days,
            vintages,
            markets: [{ ...market(5, 20261225, "FirstPrint"), settle: VOID }],
          },
        }),
      ).map((r) => cells(r)[3]);
    expect(rows([thrown, version(20261225, "EVENING", "44")])[0]).toMatch(/^\[44°F\]/);
    expect(rows([thrown])[0]).toMatch(/^none in time, \*\*VOID\*\* in /);
  });

  it("keeps the list to a week", () => {
    const vintages = [...Array(12).keys()].map((n) => version(20261201 + n, "EVENING", "40"));
    const rows = rowsOf(daysBlock({ ...inputs, days: { ...days, vintages, markets: [] } }));
    expect(rows).toHaveLength(7);
    expect(rows[0]).toContain("Dec 12, 2026");
  });

  it("tells a developer that both cities' highs are attested-only", () => {
    const paris = inputs.days!.vintages.filter((v) => v.series === "PAR_HIGH_TEMP_C");
    const rows = rowsOf(
      seriesBlock({
        ...inputs,
        days: { ...inputs.days!, vintages: [...paris, ...days.vintages] },
      }),
    );
    const [houston, newYork] = ["HOU_HIGH_TEMP_F", "NYC_HIGH_TEMP_F"].map((id) =>
      rows.find((r) => r.includes(id))!,
    );
    expect(houston).toMatch(
      /`95` is 95°F \| `20260704` is Jul 4, 2026 \| .*\*\*Attested-only\*\* \|$/,
    );
    expect(newYork).toMatch(
      /\| `EVENING`, `MORNING`, `CORRECTED` \| Dec 25, 2026 to Dec 26, 2026 \|/,
    );
  });
});

describe("docs/DEPLOYMENTS.md on the weather markets", () => {
  it("has every market and every version, and says when there are none", () => {
    const block = deployed({ ...inputs, days });
    for (const m of days.markets) expect(block).toContain(`| ${m.id} | ${m.question} |`);
    expect(block.match(/attested-only \| none/g)).toHaveLength(days.vintages.length);
    expect(deployed({ ...inputs, days: undefined })).toBe("No weather markets yet.");
  });
});

describe("docs/EVIDENCE.md on the weather", () => {
  const block = weatherBlock(inputs);

  it("quotes the sentence that Polymarket's events share, and counts the days that changed", () => {
    expect(block).toContain(`> “${weather.polymarket.sentence}”`);
    const { days, changed_by_morning, recorded, changed_later } = weather.highs;
    for (const n of [days, changed_by_morning, recorded, changed_later])
      expect(block).toContain(n.toLocaleString("en-US"));
    expect(block).toContain("(fixtures/markets/weather.json)");
  });

  it("lists only the days on which another range was paid than the record is in, the newest first", () => {
    const listed = block.split("as its rules say:")[1]!;
    const another = weather.corrected.filter(
      (d) => d.kalshi && d.kalshi.paid !== d.kalshi.record_is_in,
    );
    expect(rowsOf(listed)).toHaveLength(another.length);
    expect(listed).toMatch(
      /\| Houston, Jul 4, 2026 \| 98°F \| 99°F \| \*\*95°F\*\* \| \[99° to 100°\]\(.*KXHIGHTHOU-26JUL04.*\) \| 95° to 96° \| [\d,]+ \|/,
    );
    expect(block).toContain(`On ${another.length} of them it had paid another range`);
  });
});
