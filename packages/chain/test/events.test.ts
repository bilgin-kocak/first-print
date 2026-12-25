import { afterEach, describe, expect, it, vi } from "vitest";
import { eventTx, nativeSac, writeNetwork } from "../src";

const net = writeNetwork({ WRITE_NETWORK: "testnet" });
const CONTRACT = nativeSac(net);
const HASHES = ["a", "b", "c"].map((c) => c.repeat(64));

/** A node that has the events of these ledgers, between its oldest and its latest one. */
function node(
  oldestLedger: number,
  latestLedger: number,
  events: Array<{ ledger: number; txHash: string }>,
) {
  const asked: Array<[number, number]> = [];
  vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => {
    const { method, params } = JSON.parse(init.body) as {
      method: string;
      params: { startLedger: number; endLedger: number; filters: unknown };
    };
    let result: object = {
      status: "healthy",
      latestLedger,
      oldestLedger,
      ledgerRetentionWindow: latestLedger - oldestLedger,
    };
    if (method === "getEvents") {
      const { startLedger, endLedger, filters } = params;
      expect(filters).toEqual([
        { type: "contract", contractIds: [CONTRACT], topics: [["AAAA", "*"]] },
      ]);
      if (startLedger < oldestLedger || startLedger > latestLedger)
        throw new Error("startLedger must be within the ledger range");
      asked.push([startLedger, endLedger]);
      const found = events
        .filter((e) => e.ledger >= startLedger && e.ledger < endLedger)
        .map((e) => ({
          type: "contract",
          contractId: CONTRACT,
          id: `${e.ledger}`,
          topic: [],
          value: "AAAAAQ==",
          inSuccessfulContractCall: true,
          ledgerClosedAt: `closed ${e.ledger}`,
          ...e,
        }));
      result = { latestLedger, events: found, cursor: "" };
    }
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result }), { status: 200 });
  });
  return asked;
}
const find = () => eventTx(net, CONTRACT, ["AAAA", "*"], "claim");

afterEach(() => vi.unstubAllGlobals());

describe("eventTx", () => {
  it("finds the newest transaction with the event, looking at the newest ledgers first", async () => {
    const asked = node(1_000, 50_000, [
      { ledger: 41_000, txHash: HASHES[0]! },
      { ledger: 49_000, txHash: HASHES[1]! },
      { ledger: 50_000, txHash: HASHES[2]! },
    ]);
    expect(await find()).toEqual({
      label: "claim",
      hash: HASHES[2],
      ledger: 50_000,
      at: "closed 50000",
      explorer: net.explorerTx(HASHES[2]!),
    });
    expect(asked).toEqual([[40_001, 50_001]]);
  });

  it("goes back as far as the node remembers, without a gap", async () => {
    const asked = node(1_000, 25_000, [{ ledger: 1_200, txHash: HASHES[0]! }]);
    expect(await find()).toMatchObject({ hash: HASHES[0] });
    expect(asked).toEqual([
      [15_001, 25_001],
      [5_001, 15_001],
      [1_100, 5_001],
    ]);
  });

  it("says so when the network has forgotten it", async () => {
    node(1_000, 5_000, []);
    expect(await find()).toBeUndefined();
  });
});
