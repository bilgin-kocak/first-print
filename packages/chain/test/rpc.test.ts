import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  Account,
  Asset,
  BASE_FEE,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
} from "@stellar/stellar-sdk";
import { clientOptions, ledgerTime, rpcServer, writeNetwork } from "../src";

const net = writeNetwork({ WRITE_NETWORK: "testnet" });

const json = (body: object, status = 200) =>
  new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, ...body }), { status });
const busy = () => json({ error: { code: -32004, message: "preflight queue full; retry later" } });
const healthy = () => json({ result: { status: "healthy" } });

/**
 * Answers the SDK's requests in turn and notes what was asked and how long it waited in between.
 */
type Answer = (signal: AbortSignal) => Response | Promise<Response>;
const node = (...answers: Answer[]) => nodeAt(net.rpcUrl, ...answers);
function nodeAt(rpcUrl: string, ...answers: Answer[]) {
  const asked: string[] = [];
  const waits: number[] = [];
  vi.stubGlobal("fetch", async (_url: string, init: { body: string; signal: AbortSignal }) => {
    asked.push((JSON.parse(init.body) as { method: string }).method);
    const answer = answers.shift();
    if (!answer) throw new Error("no more answers");
    return answer(init.signal);
  });
  const open = () =>
    rpcServer(
      { ...net, rpcUrl },
      { delayMs: 1_000, answerMs: 20, sleep: async (ms) => void waits.push(ms) },
    );
  return { server: open(), open, asked, waits };
}

afterEach(() => vi.unstubAllGlobals());

describe("ledgerTime", () => {
  it("comes with an answer of 300 bytes, not with the whole ledger", async () => {
    const { asked } = node(() =>
      json({
        result: {
          latestLedger: 6437599,
          latestLedgerCloseTime: "1798211654",
          oldestLedger: 6316640,
          oldestLedgerCloseTime: "1797606855",
          status: "NOT_FOUND",
        },
      }),
    );
    expect(await ledgerTime(net)).toBe(1_798_211_654);
    expect(asked).toEqual(["getTransaction"]);
  });
});

describe("rpcServer", () => {
  const kp = Keypair.random();
  const tx = new TransactionBuilder(new Account(kp.publicKey(), "1"), {
    fee: BASE_FEE,
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(
      Operation.payment({ destination: kp.publicKey(), asset: Asset.native(), amount: "1" }),
    )
    .setTimeout(60)
    .build();
  tx.sign(kp);

  it("asks again when the node is overloaded, and waits longer each time", async () => {
    const n = node(
      busy,
      () => new Response("Service Unavailable", { status: 503 }),
      () => new Response("", { status: 429 }),
      healthy,
    );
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

  it("asks again when a node takes the request and never answers", async () => {
    const silent = (signal: AbortSignal) =>
      new Promise<never>((_, reject) =>
        signal.addEventListener("abort", () => reject(signal.reason as Error)),
      );
    const n = node(silent, healthy);
    await expect(n.server.getHealth()).resolves.toEqual({ status: "healthy" });
    expect(n.asked).toHaveLength(2);
  });

  it("asks again when an older node puts the same answer into the simulation", async () => {
    const n = node(
      () => json({ result: { error: "preflight queue full", latestLedger: 1 } }),
      healthy,
    );
    await expect(n.server.getHealth()).resolves.toEqual({ status: "healthy" });
  });

  it("gives up after the last try and passes on what the node said", async () => {
    const n = node(busy, busy, busy, busy, busy, busy, healthy);
    await expect(n.server.getHealth()).rejects.toMatchObject({ code: -32004 });
    expect(n.asked).toHaveLength(6);
  });

  it("doesn't repeat a request that the node understood and refused", async () => {
    const refused = node(
      () => json({ error: { code: -32602, message: "invalid parameters" } }),
      healthy,
    );
    await expect(refused.server.getHealth()).rejects.toMatchObject({ code: -32602 });
    expect(refused.asked).toHaveLength(1);
    const gone = node(() => new Response("", { status: 404 }), healthy);
    await expect(gone.server.getHealth()).rejects.toThrow();
    expect(gone.asked).toHaveLength(1);
    const trapped = node(
      () => json({ result: { error: "HostError: Error(Contract, #4)", latestLedger: 1 } }),
      healthy,
    );
    await expect(trapped.server.getHealth()).resolves.toMatchObject({
      error: "HostError: Error(Contract, #4)",
    });
  });

  describe("when one of its nodes is a ledger behind the others", () => {
    const at =
      (latestLedger: number, more = {}) =>
      () =>
        json({ result: { latestLedger, ...more } });
    const ours = at(8, { status: "SUCCESS", ledger: 8 });

    it("doesn't take an answer from before our last transaction", async () => {
      const n = nodeAt("https://late.example", ours, at(7), at(7), at(8));
      await n.server._getTransaction("ab");
      await expect(n.server.getFeeStats()).resolves.toEqual({ latestLedger: 8 });
      expect(n.waits).toEqual([1_000, 2_000]);
    });

    it("knows of that transaction in every client of the same address, and in no other", async () => {
      const n = nodeAt("https://shared.example", ours, at(7), at(9), at(7));
      await n.server._getTransaction("ab");
      await expect(n.open().getFeeStats()).resolves.toEqual({ latestLedger: 9 });
      const elsewhere = rpcServer({ ...net, rpcUrl: "https://elsewhere.example" });
      await expect(elsewhere.getFeeStats()).resolves.toEqual({ latestLedger: 7 });
    });

    it("asks another one to send, if that one refused the sequence number", async () => {
      const refused = at(7, { status: "ERROR", hash: "ab", latestLedgerCloseTime: "1" });
      const taken = at(8, { status: "PENDING", hash: "ab", latestLedgerCloseTime: "1" });
      const n = nodeAt("https://refusing.example", ours, refused, taken);
      await n.server._getTransaction("cd");
      await expect(n.server.sendTransaction(tx)).resolves.toMatchObject({ status: "PENDING" });
      expect(n.asked).toEqual(["getTransaction", "sendTransaction", "sendTransaction"]);
    });

    it("lets it take a transaction", async () => {
      const taken = at(7, { status: "PENDING", hash: "ab", latestLedgerCloseTime: "1" });
      const n = nodeAt("https://taking.example", ours, taken);
      await n.server._getTransaction("cd");
      await expect(n.server.sendTransaction(tx)).resolves.toMatchObject({ status: "PENDING" });
      expect(n.waits).toEqual([]);
    });

    it("takes what there is after the last try", async () => {
      const n = nodeAt("https://stuck.example", ours, ...Array.from({ length: 6 }, () => at(7)));
      await n.server._getTransaction("ab");
      await expect(n.server.getFeeStats()).resolves.toEqual({ latestLedger: 7 });
      expect(n.waits).toEqual([1_000, 2_000, 4_000, 8_000, 16_000]);
    });
  });

  describe("sendTransaction", () => {
    const said = (status: string) => () =>
      json({ result: { status, hash: "ab", latestLedger: 1, latestLedgerCloseTime: "1" } });
    const unknown = said("NOT_FOUND");
    const lost = () => new Response("Bad Gateway", { status: 502 });

    it("sends again when the network's queue is full", async () => {
      const n = node(said("TRY_AGAIN_LATER"), unknown, said("PENDING"));
      await expect(n.server.sendTransaction(tx)).resolves.toMatchObject({
        status: "PENDING",
        hash: "ab",
      });
      expect(n.asked).toEqual(["sendTransaction", "getTransaction", "sendTransaction"]);
    });

    // What testnet says about a transaction that is in a ledger already: "come back later" for half
    // a minute, and after that an error, because its sequence number is used.
    it.each(["DUPLICATE", "TRY_AGAIN_LATER", "ERROR"])(
      "knows from %s and a look at the ledger that an earlier try got through",
      async (status) => {
        const n = node(lost, said(status), said("SUCCESS"));
        await expect(n.server.sendTransaction(tx)).resolves.toMatchObject({
          status: "PENDING",
          hash: "ab",
        });
      },
    );

    it("takes a duplicate for sent although no ledger has it yet", async () => {
      const n = node(lost, said("DUPLICATE"), unknown);
      await expect(n.server.sendTransaction(tx)).resolves.toMatchObject({ status: "PENDING" });
      expect(n.asked).toEqual(["sendTransaction", "sendTransaction"]);
    });

    it("gives up when the queue stays full", async () => {
      const n = node(...Array.from({ length: 6 }, () => [said("TRY_AGAIN_LATER"), unknown]).flat());
      const { status } = await n.server.sendTransaction(tx);
      expect(status).toBe("TRY_AGAIN_LATER");
      expect(n.waits).toEqual([1_000, 2_000, 4_000, 8_000, 16_000]);
    });

    it("passes on an error of the transaction itself", async () => {
      const n = node(said("ERROR"), unknown, said("PENDING"));
      await expect(n.server.sendTransaction(tx)).resolves.toMatchObject({ status: "ERROR" });
      expect(n.asked).toEqual(["sendTransaction", "getTransaction"]);
    });

    describe("when a node took it and no ledger has it", () => {
      beforeEach(() => vi.useFakeTimers({ now: 0, toFake: ["Date"] }));
      afterEach(() => vi.useRealTimers());

      /** Sends it, then asks for it at these seconds. */
      async function asking(n: ReturnType<typeof node>, ...seconds: number[]) {
        await n.server.sendTransaction(tx);
        for (const s of seconds) {
          vi.setSystemTime(s * 1_000);
          expect(await n.server.getTransaction("ab")).toMatchObject({ status: "NOT_FOUND" });
        }
        return n.asked.slice(1).map((m) => m.replace("Transaction", ""));
      }

      it("sends it again every 15 seconds while it's asked for", async () => {
        const n = node(
          said("PENDING"),
          unknown,
          unknown,
          said("PENDING"),
          unknown,
          unknown,
          said("DUPLICATE"),
        );
        expect(await asking(n, 5, 15, 25, 30)).toEqual([
          "get",
          "get",
          "send",
          "get",
          "get",
          "send",
        ]);
      });

      it.each([
        ["says that its number is used", said("ERROR")],
        ["doesn't answer", () => new Response("", { status: 404 })],
      ])("goes on asking when the node %s", async (_what, answer) => {
        const n = node(said("PENDING"), unknown, answer, unknown);
        expect(await asking(n, 20, 21)).toEqual(["get", "send", "get"]);
      });

      it("doesn't send one that it is only asked about", async () => {
        const n = node(unknown);
        vi.setSystemTime(60_000);
        await n.server.getTransaction("ab");
        expect(n.asked).toEqual(["getTransaction"]);
      });
    });
  });
});

describe("clientOptions", () => {
  it("gives every contract client the patient server, and a fee that still gets in when testnet is crowded", () => {
    const o = clientOptions(net);
    expect(o.server.serverURL.toString()).toBe(new URL(net.rpcUrl).toString());
    // What testnet asked for on Dec 31, 2026 when it turned an offer of 10,000 away.
    expect(Number(o.fee)).toBeGreaterThan(54_112);
  });
});
