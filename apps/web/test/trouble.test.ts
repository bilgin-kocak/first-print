import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ContractCallError, FriendbotError, TransactionFailedError } from "@first-print/chain/tx";
import { HorizonNotFound } from "../src/horizon";
import { trouble } from "../src/trouble";

beforeEach(() => void vi.spyOn(console, "warn").mockImplementation(() => {}));
afterEach(() => void vi.restoreAllMocks());

describe("trouble", () => {
  it.each([
    [
      new FriendbotError('friendbot 429 for GABC (try 4 of 4): {"status": 429}'),
      "friendbot, which makes the test accounts, didn’t answer",
    ],
    [new ContractCallError("bet", "BettingClosed"), "the contract answered BettingClosed"],
    [
      new TransactionFailedError("bet", "ab".repeat(32), "FAILED"),
      "the transaction failed on the ledger",
    ],
    [
      new TransactionFailedError("bet", "ab".repeat(32), "NOT_FOUND"),
      "the network gave no clear answer",
    ],
    [
      new HorizonNotFound("https://horizon.stellar.org/transactions/ab"),
      "Horizon has no record of that transaction",
    ],
    [
      new Error("Horizon answered 503 for https://horizon.stellar.org/transactions/ab"),
      "the network gave no clear answer",
    ],
    [new TypeError("Failed to fetch"), "the network gave no clear answer"],
  ])("puts it in words, and leaves the error's own text to the console: %s", (e, words) => {
    expect(trouble(e)).toBe(words);
    expect(console.warn).toHaveBeenCalledWith(e);
  });
});
