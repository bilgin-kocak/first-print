import type { contract } from "@stellar/stellar-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TransactionFailedError, askUntil, send, writeNetwork } from "../src";

const net = writeNetwork({ WRITE_NETWORK: "testnet" });

/** An assembled call whose simulation passed and whose submission ended as given. */
function assembled(response: object) {
  return Promise.resolve({
    options: { contractId: "C" },
    simulationData: { result: { retval: { type: "scvU64" } } },
    result: 1n,
    signAndSend: async () => ({
      sendTransactionResponse: { hash: "ab" },
      getTransactionResponse: response,
      get result() {
        if (!("returnValue" in response)) throw new Error("no return value");
        return 1n;
      },
    }),
  } as unknown as contract.AssembledTransaction<bigint>);
}

describe("send", () => {
  it("returns the result and the record of a transaction that succeeded", async () => {
    const r = await send(
      net,
      "create",
      assembled({ status: "SUCCESS", ledger: 7, returnValue: {} }),
    );
    expect(r.result).toBe(1n);
    expect(r.record).toMatchObject({ hash: "ab", ledger: 7, label: "create" });
  });

  it("names the transaction when it fails on chain after a clean simulation", async () => {
    const e = await send(net, "create", assembled({ status: "FAILED", ledger: 7 })).catch(
      (x: unknown) => x,
    );
    expect(e).toBeInstanceOf(TransactionFailedError);
    expect(e).toMatchObject({
      hash: "ab",
      status: "FAILED",
      message: "create: transaction ab ended FAILED",
    });
  });

  it("does not report an unconfirmed transaction as a success", async () => {
    await expect(send(net, "bet", assembled({ status: "NOT_FOUND" }))).rejects.toThrow(
      /ended NOT_FOUND/,
    );
  });
});

describe("askUntil", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("asks a node that is a ledger behind again, until its answer shows the change", async () => {
    const answers = ["Open", "Open", "Void"];
    const settled = askUntil(
      async () => answers.shift(),
      (state) => state !== "Open",
    );
    await vi.runAllTimersAsync();
    expect(await settled).toBe("Void");
  });

  it("doesn't pass on an answer that never shows it", async () => {
    const stuck = expect(
      askUntil(
        async () => "Open",
        (state) => state !== "Open",
      ),
    ).rejects.toThrow("still answers from before it");
    await vi.runAllTimersAsync();
    await stuck;
  });
});
