import type { OfficialPosting } from "@first-print/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FIXTURES } from "../src/data";
import { sha256Hex } from "../src/hash";
import { compare, flipOneByte } from "../src/tamper";
import { verifyInBrowser } from "../src/verify";
import { bytes, fixturePdf, json, mockFetch, posting, postingRoutes } from "./helpers";

const doc = (file: string) => {
  const d = FIXTURES.find((f) => f.file === file);
  if (!d) throw new Error(file);
  return d;
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("verifyInBrowser", () => {
  const second = doc("gdp3q26-2nd.pdf");
  const p = posting("1380dc13");

  it("matches the Nov 25 PDF to the memo Horizon returns", async () => {
    mockFetch(...postingRoutes(second.file, fixturePdf(second.file), p));
    const r = await verifyInBrowser(second, "https://horizon.test");
    expect(r.ok).toBe(true);
    expect(r.checks.map((c) => [c.check, c.ok])).toEqual([
      ["Document hash", true],
      ["Commerce posting", true],
      ["Hash = memo", true],
    ]);
    expect(r.checks[0]?.detail).toContain(
      "b7531a27785dab20a2632d1a029e25dc9b75c5e0ea5472ee16fa52a22ce9c4bf",
    );
  });

  it("fails when one byte of the PDF changed", async () => {
    mockFetch(...postingRoutes(second.file, flipOneByte(fixturePdf(second.file)), p));
    const r = await verifyInBrowser(second, "https://horizon.test");
    expect(r.ok).toBe(false);
    expect(r.checks.at(-1)).toMatchObject({ check: "Hash = memo", ok: false });
  });

  it("fails when the transaction is not an official self-payment", async () => {
    mockFetch(...postingRoutes(second.file, fixturePdf(second.file), p, { to: "GBSOMEONEELSE" }));
    const r = await verifyInBrowser(second, "https://horizon.test");
    expect(r.ok).toBe(false);
    expect(r.checks.at(-1)?.detail).toContain("not an official posting");
  });

  it("fails without a memo when Horizon doesn't have a Horizon-era posting or doesn't answer", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const pdf = (u: string) =>
      u.endsWith(`pdf/${second.file}`)
        ? new Response(fixturePdf(second.file).slice().buffer)
        : undefined;
    const offline = () => {
      throw new TypeError("Failed to fetch");
    };
    const answers = [
      [() => undefined, "couldn’t be read: Horizon has no record of that transaction"],
      [
        () => new Response("", { status: 503 }),
        "couldn’t be read: the network gave no clear answer",
      ],
      [offline, "couldn’t be read: the network gave no clear answer"],
    ] as const;
    for (const [horizon, detail] of answers) {
      mockFetch(pdf, horizon);
      const r = await verifyInBrowser(second, "https://horizon.test");
      expect(r).toMatchObject({ ok: false, memo: undefined });
      expect(r.checks.at(-1)).toEqual({ ok: false, check: "Commerce posting", detail });
    }
  });

  it("has nothing to compare a document with that Commerce never posted a hash for", async () => {
    mockFetch(...postingRoutes(second.file, fixturePdf(second.file), p));
    const r = await verifyInBrowser({ ...second, posting: null }, "https://horizon.test");
    expect(r).toMatchObject({ ok: false, memo: undefined });
    expect(r.checks.at(-1)?.detail).toBe("no Commerce posting carries this document’s hash");
  });

  it("throws when the page's copy of the PDF can't be loaded", async () => {
    mockFetch();
    await expect(verifyInBrowser(second, "https://horizon.test")).rejects.toThrow(/404/);
  });

  describe("when Horizon has no record of a posting in this repo", () => {
    /** A Horizon without the posting, which says what its first ledger is. */
    const without = (file: string, first?: number) =>
      mockFetch(
        (u) => (u.endsWith(`pdf/${file}`) ? bytes(fixturePdf(file)) : undefined),
        (u) =>
          first && u === "https://horizon.test/"
            ? json({ history_elder_ledger: first })
            : undefined,
      );

    it("uses the committed memo if Horizon has dropped that part of its history", async () => {
      for (const file of ["gdp2q25-2nd.pdf", second.file]) {
        const { ledger, memo_hex } = posting(doc(file).posting!.tx_hash);
        without(file, ledger + 1);
        const r = await verifyInBrowser(doc(file), "https://horizon.test");
        expect(r).toMatchObject({ ok: true, memo: memo_hex });
        expect(r.checks[1]).toMatchObject({ check: "Commerce posting", ok: null });
        expect(r.checks[1]!.detail).toContain(`before ledger ${ledger + 1}`);
        expect(r.checks[2]).toMatchObject({ check: "Hash = memo", ok: true });
      }
    });

    it("fails if Horizon should have it, or doesn't say what it has", async () => {
      vi.spyOn(console, "warn").mockImplementation(() => {});
      for (const first of [p.ledger, undefined]) {
        without(second.file, first);
        const r = await verifyInBrowser(second, "https://horizon.test");
        expect(r).toMatchObject({ ok: false, memo: undefined });
      }
    });
  });

  it("shows the January 2026 case: BEA's current file no longer matches its posting", async () => {
    const updated = doc("gdp3q25-updated.pdf");
    const p2 = posting(updated.posting!.tx_hash.slice(0, 8));
    mockFetch(...postingRoutes(updated.file, fixturePdf(updated.file), p2));
    const r = await verifyInBrowser(updated, "https://horizon.test");
    expect(r.ok).toBe(false);
    expect(r.checks.at(-1)?.detail).toContain("not the file Commerce posted");
  });
});

describe("the tamper panel's comparison", () => {
  const check = async (file: Uint8Array, latest?: OfficialPosting[]) =>
    compare(await sha256Hex(file), latest);

  it("finds the Commerce posting for an untouched BEA PDF", async () => {
    const r = await check(fixturePdf("gdp3q26-adv.pdf"));
    expect(r.match?.tx_hash).toBe(posting("43eb3ff0").tx_hash);
    expect(r.match?.doc?.extraction.label).toBe("ADV");
    expect(r.compared).toBe(15);
  });

  it("finds no posting once one byte changes", async () => {
    const r = await check(flipOneByte(fixturePdf("gdp3q26-adv.pdf")));
    expect(r.match).toBeUndefined();
  });

  it("also compares with postings newer than the committed list", async () => {
    const data = new TextEncoder().encode("a document posted after the fixtures were committed");
    const memo = await sha256Hex(data);
    const latest = [
      {
        tx_hash: "f".repeat(64),
        ledger: 1,
        posted_at: "2026-12-23T20:00:00Z",
        memo_hex: memo,
        amount: "0",
        asset: "native",
        source_sequence: "17",
        data_source: "horizon" as const,
      },
    ];
    const r = await check(data, latest);
    expect(r.compared).toBe(16);
    expect(r.match).toMatchObject({ tx_hash: "f".repeat(64) });
  });
});
