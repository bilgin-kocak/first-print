import { nativeToScVal } from "@stellar/stellar-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  confirmations,
  confirmingAccounts,
  eventTx,
  nativeSac,
  witnessClient,
  writeNetwork,
} from "../src";

const net = writeNetwork({ WRITE_NETWORK: "testnet" });
const CONTRACT = nativeSac(net);
const HASHES = ["a", "b", "c"].map((c) => c.repeat(64));
/** How the SDK is told which contract type each field has. */
type Hints = Parameters<typeof nativeToScVal>[1];

/** A node that has the events of these ledgers, between its oldest and its latest one. */
function node(
  oldestLedger: number,
  latestLedger: number,
  events: Array<{ ledger: number; txHash: string; topic?: string[]; value?: string }>,
  wanted = ["AAAA", "*"],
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
      expect(filters).toEqual([{ type: "contract", contractIds: [CONTRACT], topics: [wanted] }]);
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

describe("confirmations", () => {
  it("are read from the witness's events, oldest first", async () => {
    const wanted = witnessClient(net, CONTRACT).confirmedEventFilter();
    /** What the contract emits when a run with this number confirms so many figures. */
    const confirmed = (id: number, figures: number) => {
      const run = { at: 1_798_000_000n, id: BigInt(id), owner: 7n, repository: "somebody/reads" };
      const claims = Array.from({ length: figures }, () => new Uint8Array(32));
      const u64 = ["symbol", "u64"];
      const fields = { at: u64, id: u64, owner: u64, repository: ["symbol", "string"] };
      const spec = { type: { claims: ["symbol"], run: ["symbol", fields] } };
      return {
        topic: wanted.filter((t) => t !== "*"),
        value: nativeToScVal({ claims, run }, spec as unknown as Hints).toXDR("base64"),
      };
    };
    node(
      1_000,
      30_000,
      [
        { ledger: 2_000, txHash: HASHES[0]!, ...confirmed(501, 3) },
        { ledger: 29_000, txHash: HASHES[1]!, ...confirmed(502, 1) },
        { ledger: 29_500, txHash: HASHES[2]!, ...confirmed(503, 2) },
      ],
      wanted,
    );
    const of = (run: string, figures: number, at: string, tx: string) => ({
      ...{ repository: "somebody/reads", run, figures, at, tx },
    });
    const all = [
      of("501", 3, "closed 2000", HASHES[0]!),
      of("502", 1, "closed 29000", HASHES[1]!),
      of("503", 2, "closed 29500", HASHES[2]!),
    ];
    expect(await confirmations(net, CONTRACT)).toEqual(all);
    // Only what is newer than those a deployment file has already.
    expect(await confirmations(net, CONTRACT, all.slice(0, 2))).toEqual(all.slice(2));
    expect(await confirmations(net, CONTRACT, all)).toEqual([]);
  });

  it("are added up for each account, whatever repository they ran in", () => {
    const run = (repository: string, id: string, figures: number) => ({
      ...{ repository, run: id, figures, at: `day ${id}`, tx: `tx ${id}` },
    });
    const all = [run("us/oracle", "1", 50), run("friend/a", "2", 56), run("us/other", "3", 6)];
    expect(confirmingAccounts([...all, run("friend/b", "4", 2)])).toEqual([
      { name: "us", figures: 56, last: all[2] },
      { name: "friend", figures: 58, last: run("friend/b", "4", 2) },
    ]);
    expect(confirmingAccounts([])).toEqual([]);
  });
});
