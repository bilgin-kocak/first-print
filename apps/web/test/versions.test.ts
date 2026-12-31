import { describe, expect, it } from "vitest";
import type { Vintage } from "@first-print/bindings/oracle";
import { release, type VintageRecord } from "../src/data";
import { jobs } from "../src/format";
import {
  gdpPeriods,
  nextFinal,
  payrollRows,
  recordsOf,
  standing,
  versionFacts,
  versionRows,
  type Records,
  type VersionRow,
} from "../src/versions";
import { deploymentOf, vintage } from "./builders";
import { posting } from "./helpers";

const now = 1_798_300_000n;
const deployment = deploymentOf();
const second = posting("1380dc13");
const [adv, sec] = versionRows(20263);
/** BEA has published it, and this build has no document of it. */
const third: VersionRow = { period: 20263, label: "THIRD", records: [] };
const record: VintageRecord = {
  series: "US_REAL_GDP_SAAR",
  period: 20263,
  label: "SECOND",
  attempt: 0,
  value: "43",
  released_at: 1795613400,
  doc_sha256: second.memo_hex,
  tier: "GovAnchored",
  commerce_tx: second.tx_hash,
  propose_tx: "b".repeat(64),
};
const final = { tag: "Final", values: undefined } as const;
const proposed = { tag: "Proposed", values: undefined } as const;
const voided = { tag: "Voided", values: undefined } as const;
const onChain = (...value: Vintage[]): Records => ({ state: "ok", value });
const loading: Records = { state: "loading" };
const failed: Records = { state: "failed", why: "the network gave no clear answer" };

describe("rows", () => {
  it("lists GDP quarters newest first and leaves out the Q3 2025 INITIAL/UPDATED releases", () => {
    const periods = gdpPeriods();
    expect(periods[0]).toBe(20263);
    expect(periods).toContain(20261);
    expect(periods).not.toContain(20253);
    // One that only the oracle has.
    expect(
      gdpPeriods(deploymentOf({ vintages: [{ ...record, period: 20264, label: "ADV" }] }))[0],
    ).toBe(20264);
  });

  it("builds Q3 2026 as ADV 3.4 → SECOND 4.3 → THIRD without a document", () => {
    const rows = versionRows(20263);
    expect(rows.map((r) => r.label)).toEqual(["ADV", "SECOND", "THIRD"]);
    expect(rows[0]?.fixture?.extraction.value).toBe("34");
    expect(rows[1]?.fixture?.extraction.value).toBe("43");
    expect(rows[2]?.fixture).toBeUndefined();
  });

  it("attaches the oracle records of the selected deployment", () => {
    const d = deploymentOf({
      vintages: [
        {
          series: "US_REAL_GDP_SAAR",
          period: 20263,
          label: "ADV",
          attempt: 0,
          value: "34",
          released_at: 1,
          doc_sha256: "aa",
          tier: "GovAnchored",
          propose_tx: "p1",
        },
        {
          series: "US_PAYEMS_CHG",
          period: 202506,
          label: "FIRST",
          attempt: 0,
          value: "147",
          released_at: 1,
          doc_sha256: "bb",
          tier: "AttestedOnly",
          propose_tx: "p2",
        },
      ],
    });
    const rows = versionRows(20263, d);
    expect(rows[0]?.records.map((r) => r.propose_tx)).toEqual(["p1"]);
    expect(rows[1]?.records).toEqual([]);
  });

  it("builds June 2025 payrolls as +147K → +14K → −13K → −20K from the ALFRED vintages", () => {
    const rows = payrollRows();
    expect(rows.map((r) => r.label)).toEqual(["FIRST", "REV1", "REV2", "BENCH"]);
    expect(rows.map((r) => r.doc && jobs(r.doc.extraction.value!))).toEqual([
      "+147K",
      "+14K",
      "−13K",
      "−20K",
    ]);
    expect(rows.map((r) => r.doc?.vintage)).toEqual([
      "2025-07-03",
      "2025-08-01",
      "2025-09-05",
      "2026-02-11",
    ]);
  });

  it("keeps the oracle's records of one label, and passes on that there is no answer", () => {
    const vintages = [vintage("ADV", 34n, "aa", final), vintage("SECOND", 43n, "bb", final)];
    expect(recordsOf({ state: "ok", value: { skipped: [], vintages } }, "SECOND")).toMatchObject({
      state: "ok",
      value: [{ input: { value: 43n } }],
    });
    expect(recordsOf(failed, "SECOND")).toBe(failed);
  });
});

describe("nextFinal", () => {
  it("is when the first version that can still be challenged becomes final", () => {
    const of = (...vintages: Vintage[]) => nextFinal({ skipped: [], vintages });
    expect(of()).toBeUndefined();
    expect(of(vintage("ADV", 34n, "aa", final, 5n))).toBeUndefined();
    expect(
      of(
        vintage("ADV", 34n, "aa", final, 5n),
        vintage("SECOND", 43n, "bb", proposed, 9n),
        vintage("THIRD", 43n, "cc", proposed, 7n),
      ),
    ).toBe(7n);
  });
});

describe("standing", () => {
  const doc = release(20263, "SECOND");
  const wrong = vintage("SECOND", 99n, "aa", voided);
  const right = vintage("SECOND", 43n, second.tx_hash, final);
  const cases: Array<
    [
      string,
      Omit<Parameters<typeof standing>[0], "now">,
      { text: string; tone: string; value?: string | bigint; thrownOut?: boolean },
    ]
  > = [
    [
      "final",
      { deployment, record, doc, chain: onChain(right) },
      { text: "On the oracle for good", tone: "good", value: 43n },
    ],
    [
      "still open",
      { deployment, chain: onChain({ ...right, status: proposed, finalizes_at: now + 60n }) },
      { text: "Proposed", tone: "info", value: 43n },
    ],
    [
      "disputed",
      { deployment, chain: onChain({ ...right, status: { tag: "Disputed", values: undefined } }) },
      { text: "Disputed", tone: "warn", value: 43n },
    ],
    [
      "proposed again after a challenge",
      { deployment, record, doc, chain: onChain(wrong, right) },
      { text: "On the oracle for good", tone: "good", value: 43n },
    ],
    // The file still has the record, but the figure in it was thrown out. BEA's own document
    // stands.
    [
      "thrown out",
      { deployment, record: { ...record, value: "99" }, doc, chain: onChain(wrong) },
      { text: "Voided after a challenge", tone: "bad", value: "43", thrownOut: true },
    ],
    [
      "thrown out, without a document",
      { deployment, record: { ...record, value: "99" }, chain: onChain(wrong) },
      { text: "Voided after a challenge", tone: "bad", thrownOut: true },
    ],
    [
      "being read",
      { deployment, record, doc, chain: loading },
      { text: "Reading the oracle", tone: "neutral", value: "43" },
    ],
    [
      "unreadable, recorded",
      { deployment, record, doc, chain: failed },
      { text: "Recorded, oracle unreachable", tone: "warn", value: "43" },
    ],
    [
      "unreadable, not recorded",
      { deployment, doc, chain: failed },
      { text: "Oracle unreachable", tone: "warn", value: "43" },
    ],
    [
      "never proposed",
      { deployment, doc, chain: onChain() },
      { text: "Not on this oracle", tone: "neutral", value: "43" },
    ],
    [
      "without an oracle",
      { doc },
      { text: "No oracle in this build", tone: "neutral", value: "43" },
    ],
    [
      "from before the hashes",
      { deployment, early: true, chain: onChain() },
      { text: "No Commerce hash", tone: "neutral" },
    ],
    [
      "not out yet",
      { deployment, chain: onChain() },
      { text: "No Commerce hash yet", tone: "neutral" },
    ],
  ];
  it.each(cases)("%s", (_, given, { value, thrownOut = false, ...said }) => {
    expect(standing({ ...given, now })).toMatchObject(said);
    expect(standing({ ...given, now }).value).toBe(value);
    expect(standing({ ...given, now }).thrownOut).toBe(thrownOut);
  });
});

describe("versionFacts", () => {
  const facts = (row = sec!, chain?: Records) => versionFacts(row, { deployment, chain, now });

  it("takes the document's own data first, and the posting from this build", () => {
    const f = facts(
      { ...sec!, records: [record] },
      onChain(vintage("SECOND", 43n, second.tx_hash, final)),
    );
    expect(f).toMatchObject({
      known: true,
      docHash: second.memo_hex,
      memo: second.memo_hex,
      postingTx: second.tx_hash,
      postedAt: second.posted_at,
    });
    expect(f).toMatchObject({
      out: undefined,
      awaited: false,
      otherAnchor: undefined,
      releasedAt: "2026-11-25T13:30:00Z",
    });
  });

  it("knows a version that came after this build only by what the oracle stores", () => {
    const f = facts(third, onChain(vintage("THIRD", 43n, "ab".repeat(32), final)));
    expect(f).toMatchObject({
      known: true,
      docHash: "00".repeat(32),
      memo: "00".repeat(32),
      postingTx: "ab".repeat(32),
      postedAt: 0n,
      releasedAt: 0n,
      awaited: false,
    });
  });

  it("points out an anchor that isn't the posting this build knows", () => {
    expect(facts(sec, onChain(vintage("SECOND", 43n, "cd".repeat(32), final))).otherAnchor).toBe(
      "cd".repeat(32),
    );
  });

  it("shows no memo for a document from before Commerce's first posting", () => {
    expect(facts(versionRows(20251)[0])).toMatchObject({
      known: true,
      memo: undefined,
      postingTx: undefined,
      postedAt: undefined,
    });
  });

  it("waits for the hash only if the oracle was read and never had the figure", () => {
    expect(facts(third).out?.figure).toBe("4.3");
    expect(
      [undefined, onChain(), loading, failed, onChain(vintage("THIRD", 99n, "aa", voided))].map(
        (c) => facts(third, c).awaited,
      ),
    ).toEqual([true, true, false, false, false]);
    expect(facts(versionRows(20252)[0])).toMatchObject({ early: true, known: false });
    expect(facts(adv)).toMatchObject({ early: false, awaited: false });
  });
});
