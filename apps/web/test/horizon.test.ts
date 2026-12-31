/** What a payment moved, as Horizon tells it. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { transfersOf } from "../src/horizon";

afterEach(() => vi.unstubAllGlobals());

const HORIZON = "https://horizon.example";
const change = (over: object = {}) => ({
  asset_type: "native",
  type: "transfer",
  from: "CAID",
  to: "GBETTOR",
  amount: "100.0000000",
  ...over,
});
/** Answers one request after the other: a status, or the balance changes of one operation. */
function answers(...list: Array<number | object[] | undefined>) {
  const asked: string[] = [];
  vi.stubGlobal("fetch", async (url: string) => {
    asked.push(url);
    const next = list[Math.min(asked.length, list.length) - 1];
    if (typeof next === "number") return new Response("", { status: next });
    return Response.json({ _embedded: { records: [{ asset_balance_changes: next }] } });
  });
  return asked;
}

describe("transfersOf", () => {
  it("reads who got how much, without the zeros behind the point", async () => {
    const asked = answers([
      change(),
      change({ to: "GHOUSE", amount: "0.5000000" }),
      change({ asset_code: "USDC", amount: "1200.0000000" }),
      change({ type: "mint" }),
    ]);
    expect(await transfersOf("abc", HORIZON, async () => {})).toEqual([
      { from: "CAID", to: "GBETTOR", amount: "100", asset: "XLM" },
      { from: "CAID", to: "GHOUSE", amount: "0.5", asset: "XLM" },
      { from: "CAID", to: "GBETTOR", amount: "1200", asset: "USDC" },
    ]);
    expect(asked).toEqual([`${HORIZON}/transactions/abc/operations`]);
  });

  it("waits until Horizon has the transaction, but not for ever", async () => {
    const sleep = vi.fn(async () => {});
    answers(404, 404, [change()]);
    expect(await transfersOf("abc", HORIZON, sleep)).toHaveLength(1);
    expect(sleep).toHaveBeenCalledTimes(2);
    const asked = answers(404);
    await expect(transfersOf("abc", HORIZON, sleep)).rejects.toThrow();
    expect(asked).toHaveLength(8);
  });

  it("gives up at once on another error, and takes a transaction that moved nothing", async () => {
    const asked = answers(503);
    await expect(transfersOf("abc", HORIZON, async () => {})).rejects.toThrow("503");
    expect(asked).toHaveLength(1);
    answers(undefined);
    expect(await transfersOf("abc", HORIZON, async () => {})).toEqual([]);
  });
});
