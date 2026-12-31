import { describe, expect, it } from "vitest";
import { FIXTURES, LABOR, POSTINGS, loadDeployments } from "../src/data";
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
});
