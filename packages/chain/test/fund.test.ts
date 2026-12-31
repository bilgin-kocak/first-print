import { afterEach, describe, expect, it, vi } from "vitest";
import { Keypair } from "@stellar/stellar-sdk";
import { fund, type Net } from "../src";

// Nothing listens on port 9, so getAccount fails at once and fund asks friendbot.
const net: Net = {
  name: "local",
  passphrase: "Standalone Network ; February 2017",
  rpcUrl: "http://127.0.0.1:9/rpc",
  horizonUrl: "http://127.0.0.1:9",
  friendbotUrl: "http://friendbot.invalid/",
  allowHttp: true,
  explorerTx: () => undefined,
  explorerContract: () => undefined,
};
const pk = Keypair.random().publicKey();

function answers(...rs: Array<Response | Error>) {
  const calls: string[] = [];
  const fetch = (async (url: string) => {
    calls.push(url);
    const r = rs.shift();
    if (!r) throw new Error("no more answers");
    if (r instanceof Error) throw r;
    return r;
  }) as unknown as typeof globalThis.fetch;
  return { fetch, calls };
}
const noSleep = { sleep: async () => {} };

afterEach(() => vi.unstubAllGlobals());

describe("fund", () => {
  it("retries friendbot's 502 while a local network starts", async () => {
    const f = answers(
      new Response("Bad Gateway", { status: 502 }),
      new Error("ECONNRESET"),
      new Response("{}", { status: 200 }),
    );
    await expect(fund(net, pk, { ...noSleep, fetch: f.fetch })).resolves.toBe("funded");
    expect(f.calls).toHaveLength(3);
    expect(f.calls[0]).toContain(`addr=${pk}`);
  });

  it("waits longer each time when friendbot is overloaded", async () => {
    const waits: number[] = [];
    const f = answers(
      new Response("slow down", { status: 429 }),
      new Response("oops", { status: 500 }),
      new Response("{}", { status: 200 }),
    );
    const sleep = async (ms: number) => void waits.push(ms);
    // The node that is asked first waits in its own way, so only the last two are friendbot's.
    await expect(fund(net, pk, { sleep, fetch: f.fetch })).resolves.toBe("funded");
    expect(waits.slice(-2)).toEqual([5_000, 10_000]);
  });

  it("waits until a node has the ledger with the new account", async () => {
    const f = answers(new Response('{"successful":true,"hash":"ab"}'));
    const said = [{ status: "NOT_FOUND" }, { status: "SUCCESS", ledger: 5 }];
    const looked: unknown[] = [];
    vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => {
      const { method, params } = JSON.parse(init.body) as { method: string; params: unknown };
      if (method === "getLedgerEntries") {
        return new Response('{"result":{"entries":[],"latestLedger":4}}');
      }
      looked.push(params);
      return new Response(JSON.stringify({ result: { latestLedger: 5, ...said.shift() } }));
    });
    await expect(fund(net, pk, { ...noSleep, fetch: f.fetch })).resolves.toBe("funded");
    expect(looked).toEqual([{ hash: "ab" }, { hash: "ab" }]);
  });

  it("treats an existing account as funded", async () => {
    const f = answers(
      new Response('{"detail":"op_already_exists createAccountAlreadyExist"}', { status: 400 }),
    );
    await expect(fund(net, pk, { ...noSleep, fetch: f.fetch })).resolves.toBe("exists");
  });

  it("gives up at once on another 4xx, and after the last try on 5xx", async () => {
    const bad = answers(new Response("bad addr", { status: 400 }));
    await expect(fund(net, pk, { ...noSleep, fetch: bad.fetch })).rejects.toThrow(
      /friendbot 400 .*try 1 of 6/,
    );
    const down = answers(...Array.from({ length: 3 }, () => new Response("down", { status: 503 })));
    await expect(fund(net, pk, { ...noSleep, fetch: down.fetch, attempts: 3 })).rejects.toThrow(
      /friendbot 503 .*try 3 of 3/,
    );
  });
});
