// @vitest-environment node
/**
 * What the page sends to the market contract when a visitor plays, and what it reads from the
 * answers. Those are testnet's own, recorded while one market was played through.
 */
import { Address, Keypair, TransactionBuilder, scValToNative } from "@stellar/stellar-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Side, Terms } from "@first-print/bindings/market";
import demo from "../../../deployments/testnet.json";
import recorded from "../../../fixtures/live/one-market.json";
import type { Deployment } from "../src/data";
import { marketChain } from "../src/market-chain";
import { live } from "./live";

const deployment = { ...demo, file: "testnet.json", kind: "demo" } as unknown as Deployment;
const answers = recorded.answers as Record<string, { hash?: string; latestLedger: number }>;
const visitor = Keypair.random();
const user = visitor.publicKey();

/** One call of a contract, as the page asked for it. */
interface Called {
  from: string;
  contract: string;
  fn: string;
  args: unknown[];
}

function called(envelope: string): Called {
  const tx = TransactionBuilder.fromXDR(envelope, deployment.network_passphrase);
  const [op] = tx.operations;
  if (!("source" in tx) || op?.type !== "invokeHostFunction") throw new Error("not a call");
  if (op.func.type !== "hostFunctionTypeInvokeContract") throw new Error("not a contract's");
  const { contractAddress, functionName, args } = op.func.invokeContract;
  return {
    from: tx.source,
    contract: Address.fromScAddress(contractAddress).toString(),
    fn: functionName.toString(),
    args: args.map((a) => scValToNative(a) as unknown),
  };
}

/**
 * Testnet as it answered. Notes the transactions that were sent, and whom friendbot was asked to
 * fund. The visitor's account exists from then on.
 */
function testnet({ made = true } = {}) {
  const sent: Called[] = [];
  const funded: Array<string | null> = [];
  let fn = "";
  vi.stubGlobal("fetch", async (url: string, init?: { body?: string }) => {
    if (!init?.body) {
      made = true;
      funded.push(new URL(url).searchParams.get("addr"));
      return new Response("{}");
    }
    const { method, params } = JSON.parse(init.body) as {
      method: string;
      params?: { transaction?: string };
    };
    if (params?.transaction) {
      const call = called(params.transaction);
      ({ fn } = call);
      if (method === "sendTransaction") sent.push(call);
    }
    const nobody = method === "getLedgerEntries" && !made;
    const answer = nobody ? { entries: [] } : (answers[`${fn}.${method}`] ?? answers[method]);
    // One node, which never goes back to an older ledger.
    const result = { ...answer, latestLedger: answers["claim.getTransaction"]!.latestLedger };
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result }));
  });
  return { chain: marketChain(deployment), sent, funded };
}

afterEach(() => vi.unstubAllGlobals());

const id = BigInt(recorded.id);
const no: Side = { tag: "No", values: undefined };
const from = { from: user, contract: deployment.contracts.market!.id };

describe("marketChain", () => {
  it("refuses mainnet and a deployment on another network", () => {
    expect(() => marketChain({ ...live, network: "pubnet" })).toThrow(/testnet or local/);
    expect(() =>
      marketChain({
        ...live,
        network_passphrase: "Public Global Stellar Network ; September 2015",
      }),
    ).toThrow(/not on testnet/);
    expect(() => marketChain({ ...live, contracts: { oracle: live.contracts.oracle } })).toThrow(
      /no market contract/,
    );
    expect(marketChain(live).oracle).toBe(live.contracts.oracle.id);
  });

  it("opens a market with the visitor's terms and reads its number", async () => {
    const { chain, sent } = testnet();
    const terms: Terms = {
      oracle: chain.oracle,
      token: chain.token,
      series: "US_REAL_GDP_SAAR",
      period: 20263,
      policy: { tag: "Label", values: ["SECOND"] },
      cmp: { tag: "Gt", values: undefined },
      threshold: 40n,
      scale: 1,
      betting_closes_at: 1_798_211_800n,
      resolve_by: 1_798_211_815n,
      question: "Was Q3 2026 real GDP growth above 4.0%?",
    };
    expect(await chain.create(visitor, terms)).toEqual({
      id,
      tx: answers["create.sendTransaction"]!.hash,
    });
    expect(sent).toEqual([
      {
        ...from,
        fn: "create",
        args: [user, { ...terms, policy: ["Label", "SECOND"], cmp: ["Gt"] }],
      },
    ]);
  });

  it("bets, settles and collects for the visitor's own account", async () => {
    const { chain, sent } = testnet();
    expect(await chain.bet(visitor, id, no, 5n)).toBe(answers["bet.sendTransaction"]!.hash);
    expect(await chain.settle(visitor, id)).toBe(answers["settle.sendTransaction"]!.hash);
    expect(await chain.claim(visitor, id)).toEqual({
      amount: 100_000_000n,
      tx: answers["claim.sendTransaction"]!.hash,
    });
    expect(sent).toEqual([
      { ...from, fn: "bet", args: [user, id, ["No"], 5n] },
      { ...from, fn: "settle", args: [id] },
      { ...from, fn: "claim", args: [user, id] },
    ]);
  });

  it("reads a market, a position and the time without sending anything", async () => {
    const { chain, sent, funded } = testnet();
    expect(await chain.ledgerTime()).toBe(
      Number(recorded.answers.getTransaction.latestLedgerCloseTime),
    );
    expect(await chain.market(id)).toMatchObject({
      yes_pool: 0n,
      no_pool: 100_000_000n,
      state: { tag: "Resolved", values: [{ tag: "No" }] },
      answer: { tag: "Answered", values: [{ tag: "Ready", values: [34n, "ADV", 1_793_277_000n] }] },
    });
    expect(await chain.position(id, recorded.user)).toEqual({
      yes: 0n,
      no: 100_000_000n,
      claimed: true,
    });
    expect([sent, funded]).toEqual([[], []]);
  });

  it("has friendbot fund an account once", async () => {
    const { chain, funded } = testnet({ made: false });
    await chain.fund(user);
    await chain.fund(user);
    expect(funded).toEqual([user]);
  });
});
