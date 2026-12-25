import { describe, expect, it } from "vitest";
import { EVENTS, type Log, toRevisionCase } from "./ampleforth";

const word = (n: bigint | number) => BigInt.asUintN(256, BigInt(n)).toString(16).padStart(64, "0");
const log = (topics: Array<string | number>, data: string, block = 1): Log => ({
  topics: topics.map((t) => (typeof t === "string" ? t : `0x${word(t)}`)),
  data: `0x${data}`,
  blockNumber: `0x${block.toString(16)}`,
  transactionHash: `0x${word(block)}`,
});

const TEXT = `# Generalize CPI Oracle & Correct for BEA data revision

The PCE in July 2019 when AMPL launched was 109.195. The recorded PCE for July 2019 today is now 103.422.
This means that the protocol is calculating a price target of (120.550 / 109.195) = $1.10, rather than the more correct (120.550 / 103.422) = $1.16.
4) Continue exploring alternative data sources which do not revise past data. This removes the potential impacts of future revisions.`;
function created(text = TEXT, id = 23): Log {
  const bytes = Buffer.from(text, "utf8");
  // id, seven other arguments, then the text's place, length and bytes
  const head = [id, 0, 0, 0, 0, 0, 0, 0, 9 * 32, bytes.length].map(word).join("");
  return log(
    [EVENTS.created],
    head + bytes.toString("hex").padEnd(Math.ceil(bytes.length / 32) * 64, "0"),
    100,
  );
}
const executed = (id = 23) => log([EVENTS.executed], word(id), 200);

const E18 = 10n ** 18n;
const dec = (figure: string) =>
  (BigInt(figure.replace(".", "")) * E18) / 10n ** BigInt(figure.split(".")[1]!.length);
const AT = Date.UTC(2023, 9, 2, 2) / 1000;
/**
 * [epoch, market price, index or new target, AMPL added], from the contract's own runs but with a
 * supply of 1,000.
 */
const DAYS: Array<[number, string, string, number]> = [
  [1555, "1.2805", "127.178", 90],
  [1556, "1.2478", "120.551", 70],
  [1557, "1.1744", "120.551", 40],
  [1558, "1.0648", "120.551", 0],
  [1567, "1.0624", "1.16562", -50],
];
function runs(days = DAYS): Log[] {
  let supply = 1000n;
  return days.flatMap(([epoch, price, second, change], i) => {
    const n = i === days.length - 1 ? days[0]![0] + i : epoch;
    supply += BigInt(change);
    const fields = [dec(price), dec(second), BigInt(change) * 10n ** 9n];
    const corrected = second.startsWith("1.");
    return [
      log(
        [corrected ? EVENTS.corrected : EVENTS.run, n],
        [...fields, ...(corrected ? [] : [AT + i * 86_400])].map(word).join(""),
        i + 1,
      ),
      log([EVENTS.supply, n], word(supply * 10n ** 9n), i + 1),
    ];
  });
}
const bea = {
  url: "https://bea.test",
  sha256: "00",
  date: "2023-09-28",
  quote: "updated to 2017 from 2012",
};
const on = { source: "https://node.test", policy: "0x1", token: "0x2", governor: "0x3", bea };
const read = (logs: Partial<Parameters<typeof toRevisionCase>[1]> = {}) =>
  toRevisionCase(
    on,
    { created: created(), executed: executed(), runs: runs(), ...logs },
    (block) => `block ${Number(block)}`,
    "2026-12-24T21:30:00Z",
  );

describe("toRevisionCase", () => {
  it("finds the runs on the old base and what they added near the right target", () => {
    const found = read();
    expect(found).toMatchObject({
      bea,
      proposal: {
        id: 23,
        title: "Generalize CPI Oracle & Correct for BEA data revision",
        created_at: "block 100",
        executed_at: "block 200",
      },
      base: { before: "109.195", after: "103.422" },
      wrong: {
        runs: 3,
        from: "2023-10-03T02:00:00Z",
        to: "2023-10-05T02:00:00Z",
        target: "1.1040",
        corrected: "1.1656",
        index_before: "127.178",
        index: "120.551",
      },
      needless: { runs: 1, percent: 2, ampl: "40" },
    });
    expect(found.runs).toHaveLength(5);
    expect(found.runs[0]).toMatchObject({
      epoch: 1555,
      price: "1.2805",
      index: "127.178",
      target: "1.1647",
      supply_change: "90",
      supply: "1090",
    });
    expect(found.runs[4]).toEqual({
      epoch: 1559,
      at: "block 5",
      tx: `0x${word(5)}`,
      price: "1.0624",
      target: "1.1656",
      supply_change: "-50",
      supply: "1150",
    });
  });

  it("refuses a proposal that doesn't say what is quoted, or that wasn't executed", () => {
    expect(() =>
      read({ created: created(TEXT.replace("do not revise past data", "are cheap")) }),
    ).toThrow(/proposal 23 doesn't say “Continue exploring/);
    expect(() =>
      read({
        created: created(TEXT.replace("AMPL launched was 109.195", "AMPL launched was high")),
      }),
    ).toThrow(/index of July 2019/);
    expect(() => read({ executed: executed(24) })).toThrow(/isn't number 23/);
    expect(() => read({ executed: created() })).toThrow(/aren't a proposal's logs/);
  });

  it("refuses runs that are missing, that don't match the token, or that don't show the correction", () => {
    expect(() => read({ runs: runs().slice(0, 2).concat(runs().slice(4)) })).toThrow(
      /run 1557 doesn't follow/,
    );
    expect(() =>
      read({ runs: runs().map((l, i) => (i === 3 ? { ...l, data: `0x${word(1n)}` } : l)) }),
    ).toThrow(/run 1556 didn't change the supply as it asked/);
    expect(() => read({ runs: runs().filter((l, i) => i !== 3) })).toThrow(
      /run 1556 didn't change the supply as it asked/,
    );
    expect(() => read({ runs: runs(DAYS.slice(1)) })).toThrow(/before and after BEA's change/);
    expect(() => read({ runs: runs().slice(0, 8) })).toThrow(/before and after BEA's change/);
    expect(() =>
      read({ runs: runs(DAYS.map((d) => (d[0] === 1567 ? [1567, "1.0624", "1.1040", -50] : d))) }),
    ).toThrow(/aims at 1.1040, not at 1.1656/);
  });
});
