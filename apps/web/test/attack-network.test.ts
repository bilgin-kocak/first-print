// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import original from "../../../fixtures/live/propose-2026q3-adv.json";
import recorded from "../../../fixtures/live/refused-2026q3-adv.json";
import { BAD_SIGNATURE, attack, attackChain, attackForReal, targetOf } from "../src/attack";
import { HorizonNotFound } from "../src/horizon";
import { live } from "./live";

const target = targetOf(live)!;

/**
 * Testnet as it answered when a refusal was put on its ledger. The sender exists once friendbot has
 * made it.
 */
function testnet(over: { refused?: object; friendbot?: number; final?: object } = {}) {
  const { simulate_refused, simulate_read, ...others } = recorded.answers;
  const asked: string[] = [];
  let made = false;
  vi.stubGlobal("fetch", async (_url: string, init?: { body?: string }) => {
    if (!init?.body) {
      made = true;
      return new Response("{}", { status: over.friendbot ?? 200 });
    }
    const { method, params } = JSON.parse(init.body) as {
      method: string;
      params: { transaction?: string };
    };
    asked.push(method);
    const proposes = atob(params.transaction ?? "").includes("propose");
    const answers: Record<string, object> = {
      ...others,
      ...(made ? {} : { getLedgerEntries: { entries: [] } }),
      simulateTransaction: proposes ? (over.refused ?? simulate_refused) : simulate_read,
      ...(over.final ? { getTransaction: over.final } : {}),
    };
    // One node, which never goes back to an older ledger.
    const result = { ...answers[method], latestLedger: others.getTransaction.latestLedger };
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result }));
  });
  return asked;
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("a try on testnet", () => {
  it("only simulates the call, and takes the contract's error from the answer", async () => {
    const asked = testnet();
    expect(await attack(attackChain(live), target, "overwrite", 50n)).toEqual({
      state: "refused",
      code: "LabelExists",
    });
    expect(new Set(asked)).toEqual(new Set(["simulateTransaction"]));
  });

  it("says that a signature failed, which stops the host before the contract can name an error", async () => {
    testnet({ refused: { error: "HostError: Error(Crypto, InvalidInput)", latestLedger: 1 } });
    expect(await attack(attackChain(live), target, "forge", 50n)).toEqual({
      state: "refused",
      code: BAD_SIGNATURE,
    });
  });

  it("borrows the signatures from the transaction on Horizon, and doesn't wait for it forever", async () => {
    const asked = vi.fn(
      async (_url: string, _init: RequestInit) => new Response(JSON.stringify(original)),
    );
    vi.stubGlobal("fetch", asked);
    expect(await attackChain(live).signatures(target.proposeTx)).toHaveLength(3);
    expect(asked).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(`/transactions/${target.proposeTx}$`),
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    asked.mockResolvedValue(new Response("", { status: 404 }));
    await expect(attackChain(live).signatures(target.proposeTx)).rejects.toBeInstanceOf(
      HorizonNotFound,
    );
  });

  it("sent anyway, comes from a new account and leaves a failed transaction", async () => {
    const asked = testnet();
    expect(await attackForReal(live, target, "overwrite", 50n)).toEqual({
      state: "refused",
      code: "LabelExists",
      tx: recorded.hash,
    });
    expect(asked.filter((m) => m === "sendTransaction")).toHaveLength(1);
  });

  it("doesn't call it failed when nobody has seen what became of it, and keeps the transaction to look up", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    testnet({ final: { status: "NOT_FOUND", latestLedger: 1 } });
    const sent = attackForReal(live, target, "overwrite", 50n);
    await vi.runAllTimersAsync();
    expect(await sent).toEqual({
      state: "unread",
      error: "the network gave no clear answer",
      tx: recorded.hash,
    });
  });

  it("sends nothing without an account to send from", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const asked = testnet({ friendbot: 400 });
    expect(await attackForReal(live, target, "overwrite", 50n)).toEqual({
      state: "unread",
      error: "friendbot, which makes the test accounts, didn’t answer",
    });
    expect(asked).not.toContain("sendTransaction");
  });
});
