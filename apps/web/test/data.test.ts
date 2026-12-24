import { describe, expect, it } from "vitest";
import {
  FIXTURES,
  LABOR,
  POSTINGS,
  gdpPeriods,
  jobs,
  loadDeployments,
  monthName,
  payrollRows,
  scaled,
  versionRows,
  xlm,
  type Deployment,
} from "../src/data";
import { ruleName } from "../src/components/Markets";

const base = {
  network: "testnet",
  network_passphrase: "Test SDF Network ; September 2015",
  rpc_url: "https://soroban-testnet.stellar.org",
  created_at: "2026-12-20T00:00:00Z",
  updated_at: "2026-12-20T00:00:00Z",
  accounts: {},
  vintages: [],
  markets: [],
} satisfies Partial<Deployment>;

describe("build-time data", () => {
  it("loads the committed fixtures and postings", () => {
    expect(FIXTURES.length).toBeGreaterThanOrEqual(16);
    expect(POSTINGS).toHaveLength(15);
  });

  it("lists GDP quarters newest first and leaves out the Q3 2025 INITIAL/UPDATED releases", () => {
    const periods = gdpPeriods();
    expect(periods[0]).toBe(20263);
    expect(periods).toContain(20261);
    expect(periods).not.toContain(20253);
  });

  it("builds Q3 2026 as ADV 3.4 → SECOND 4.3 → THIRD without a document", () => {
    const rows = versionRows(20263);
    expect(rows.map((r) => r.label)).toEqual(["ADV", "SECOND", "THIRD"]);
    expect(rows[0]?.fixture?.extraction.value).toBe("34");
    expect(rows[1]?.fixture?.extraction.value).toBe("43");
    expect(rows[2]?.fixture).toBeUndefined();
  });

  it("attaches the oracle records of the selected deployment", () => {
    const d: Deployment = {
      ...base,
      file: "testnet.json",
      kind: "demo",
      vintages: [
        { series: "US_REAL_GDP_SAAR", period: 20263, label: "ADV", attempt: 0, value: "34", released_at: 1, doc_sha256: "aa", tier: "GovAnchored", propose_tx: "p1" },
        { series: "US_PAYEMS_CHG", period: 202506, label: "FIRST", attempt: 0, value: "147", released_at: 1, doc_sha256: "bb", tier: "AttestedOnly", propose_tx: "p2" },
      ],
    };
    const rows = versionRows(20263, d);
    expect(rows[0]?.records.map((r) => r.propose_tx)).toEqual(["p1"]);
    expect(rows[1]?.records).toEqual([]);
  });

  it("orders deployments live first and skips files without an oracle", () => {
    const oracle = { id: "C1", deploy_tx: "t", challenge_window: 30, bond_amount: "1", as_of_grace: 1 };
    const ds = loadDeployments({
      "../../../deployments/testnet.json": { ...base, kind: "demo", contracts: { oracle } },
      "../../../deployments/testnet-live.json": { ...base, kind: "live", contracts: { oracle } },
      "../../../deployments/empty.json": { ...base, kind: "demo" },
    });
    expect(ds.map((d) => d.file)).toEqual(["testnet-live.json", "testnet.json"]);
  });

  it("builds June 2025 payrolls as +147K → +14K → −13K → −20K from the ALFRED vintages", () => {
    expect(LABOR).toHaveLength(4);
    const rows = payrollRows();
    expect(rows.map((r) => r.label)).toEqual(["FIRST", "REV1", "REV2", "BENCH"]);
    expect(rows.map((r) => r.doc && jobs(r.doc.extraction.value!))).toEqual(["+147K", "+14K", "−13K", "−20K"]);
    expect(rows.map((r) => r.doc?.vintage)).toEqual(["2025-07-03", "2025-08-01", "2025-09-05", "2026-02-11"]);
    expect(monthName(202506)).toBe("June 2025");
    expect(jobs(0n)).toBe("0K");
  });

  it("formats scaled values and stroops", () => {
    expect(scaled("43", 1)).toBe("4.3");
    expect(scaled(-6n, 1)).toBe("-0.6");
    expect(scaled("147", 0)).toBe("147");
    expect(xlm("1000000000")).toBe("100");
    expect(xlm(15_000_000n)).toBe("1.5");
    expect(xlm(12_345_678_901_234_567n)).toBe("1,234,567,890.1234567");
  });

  it("names the policies the scripts record", () => {
    expect(ruleName("FirstPrint")).toBe("First print");
    expect(ruleName("Label(SECOND)")).toBe("Second estimate");
    expect(ruleName("AsOf(1797800000)")).toMatch(/^As of Dec 2\d, 2026, \d\d:\d\d UTC$/);
    expect(ruleName("Something(else)")).toBe("Something(else)");
  });
});
