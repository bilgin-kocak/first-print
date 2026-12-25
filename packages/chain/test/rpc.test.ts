import { afterEach, describe, expect, it, vi } from "vitest";
import { Account, Asset, BASE_FEE, Keypair, Networks, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { clientOptions, rpcServer, writeNetwork } from "../src";

const net = writeNetwork({ WRITE_NETWORK: "testnet" });

const json = (body: object, status = 200) => new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, ...body }), { status });
const busy = () => json({ error: { code: -32004, message: "preflight queue full; retry later" } });
const healthy = () => json({ result: { status: "healthy" } });

/** Answers the SDK's requests in turn and notes what was asked and how long it waited in between. */
function node(...answers: Array<() => Response>) {
  const asked: string[] = [];
  const waits: number[] = [];
  vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => {
    asked.push((JSON.parse(init.body) as { method: string }).method);
    const answer = answers.shift();
    if (!answer) throw new Error("no more answers");
    return answer();
  });
  const server = rpcServer(net, { delayMs: 1_000, sleep: async (ms) => void waits.push(ms) });
  return { server, asked, waits };
}

afterEach(() => vi.unstubAllGlobals());

describe("rpcServer", () => {
  it("asks again when the node is overloaded, and waits longer each time", async () => {
    const n = node(busy, () => new Response("Service Unavailable", { status: 503 }), () => new Response("", { status: 429 }), healthy);
    await expect(n.server.getHealth()).resolves.toEqual({ status: "healthy" });
    expect(n.asked).toHaveLength(4);
    expect(n.waits).toEqual([1_000, 2_000, 4_000]);
  });

  it("asks again when the connection breaks", async () => {
    const lost = () => {
      throw new TypeError("fetch failed");
    };
    const n = node(lost, healthy);
    await expect(n.server.getHealth()).resolves.toEqual({ status: "healthy" });
  });

  it("asks again when an older node puts the same answer into the simulation", async () => {
    const n = node(() => json({ result: { error: "preflight queue full", latestLedger: 1 } }), healthy);
    await expect(n.server.getHealth()).resolves.toEqual({ status: "healthy" });
  });

  it("gives up after the last try and passes on what the node said", async () => {
    const n = node(busy, busy, busy, busy, busy, busy, healthy);
    await expect(n.server.getHealth()).rejects.toMatchObject({ code: -32004 });
    expect(n.asked).toHaveLength(6);
  });

  it("doesn't repeat a request that the node understood and refused", async () => {
    const refused = node(() => json({ error: { code: -32602, message: "invalid parameters" } }), healthy);
    await expect(refused.server.getHealth()).rejects.toMatchObject({ code: -32602 });
    expect(refused.asked).toHaveLength(1);
    const gone = node(() => new Response("", { status: 404 }), healthy);
    await expect(gone.server.getHealth()).rejects.toThrow();
    expect(gone.asked).toHaveLength(1);
    const trapped = node(() => json({ result: { error: "HostError: Error(Contract, #4)", latestLedger: 1 } }), healthy);
    await expect(trapped.server.getHealth()).resolves.toMatchObject({ error: "HostError: Error(Contract, #4)" });
  });

  describe("sendTransaction", () => {
    const kp = Keypair.random();
    const tx = new TransactionBuilder(new Account(kp.publicKey(), "1"), { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
      .addOperation(Operation.payment({ destination: kp.publicKey(), asset: Asset.native(), amount: "1" }))
      .setTimeout(60)
      .build();
    tx.sign(kp);
    const said = (status: string) => () => json({ result: { status, hash: "ab", latestLedger: 1, latestLedgerCloseTime: "1" } });

    it("sends again when the network's queue is full", async () => {
      const n = node(said("TRY_AGAIN_LATER"), said("PENDING"));
      await expect(n.server.sendTransaction(tx)).resolves.toMatchObject({ status: "PENDING", hash: "ab" });
      expect(n.asked).toEqual(["sendTransaction", "sendTransaction"]);
    });

    it("takes a duplicate for what it is: an earlier try whose answer was lost got through", async () => {
      const n = node(() => new Response("Bad Gateway", { status: 502 }), said("DUPLICATE"));
      await expect(n.server.sendTransaction(tx)).resolves.toMatchObject({ status: "PENDING", hash: "ab" });
    });

    it("passes on an error of the transaction itself", async () => {
      const n = node(said("ERROR"), said("PENDING"));
      await expect(n.server.sendTransaction(tx)).resolves.toMatchObject({ status: "ERROR" });
      expect(n.asked).toHaveLength(1);
    });
  });
});

describe("clientOptions", () => {
  it("gives every contract client the patient server, and a fee that still gets in when testnet is crowded", () => {
    const o = clientOptions(net);
    expect(o.server.serverURL.toString()).toBe(new URL(net.rpcUrl).toString());
    expect(Number(o.fee)).toBeGreaterThan(Number(BASE_FEE));
  });
});
