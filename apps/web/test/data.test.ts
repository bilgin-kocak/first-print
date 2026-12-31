import { describe, expect, it } from "vitest";
import {
  FIXTURES,
  LABOR,
  POSTINGS,
  loadDeployments,
  openOracle,
  type OpenOracle,
} from "../src/data";
import { deploymentOf } from "./builders";

describe("build-time data", () => {
  it("loads the committed fixtures and postings", () => {
    expect(FIXTURES.length).toBeGreaterThanOrEqual(16);
    expect(POSTINGS).toHaveLength(15);
    expect(LABOR).toHaveLength(4);
  });

  it("orders deployments live first and skips files without an oracle, or with one that anybody can sign for", () => {
    const { file: _, ...stored } = deploymentOf();
    const written = { ...stored, key_source: "files" as const, txs: [] };
    const ds = loadDeployments({
      "../../../deployments/testnet.json": { ...written, kind: "demo" },
      "../../../deployments/testnet-live.json": { ...written, kind: "live" },
      "../../../deployments/empty.json": { ...written, contracts: {} },
      "../../../deployments/testnet-open.json": { ...written, kind: "open" },
    });
    expect(ds.map((d) => d.file)).toEqual(["testnet-live.json", "testnet.json"]);
  });

  it("knows the oracle whose keys are published, and its witness", () => {
    const open: OpenOracle = openOracle()!;
    expect(open.oracle).toMatch(/^C[A-Z2-7]{55}$/);
    expect(open.witness).toMatch(/^C[A-Z2-7]{55}$/);
    expect(open.aid).toMatch(/^C[A-Z2-7]{55}$/);
    expect(open.threshold).toBe(2);
    expect(openOracle({})).toBeUndefined();
  });

  it("has the daily markets among the live one's, with the times of their transactions", () => {
    const [live] = loadDeployments();
    const settled = live!.markets
      .filter((m) => m.name.startsWith("nyc-high-") && m.settle)
      .map((m) => m.settle!.tx);
    expect(settled.length).toBeGreaterThan(0);
    expect(live!.txs!.map((t) => t.hash)).toEqual(expect.arrayContaining(settled));
  });

  it("has the same witness code and the same aid contract beside the live oracle", () => {
    const [live] = loadDeployments();
    expect(openOracle()!.witnessCode).toBe(live!.wasm!.witness!.sha256);
    expect(openOracle()!.aid).not.toBe(live!.contracts.aid!.id);
  });
});
