import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  FeeBumpTransaction,
  Keypair,
  SorobanDataBuilder,
  TransactionBuilder,
} from "@stellar/stellar-sdk";
import {
  ContractCallError,
  marketClient,
  oracleClient,
  read,
  sendRefused,
  writeNetwork,
} from "../src";

type Method = "getLedgerEntries" | "simulateTransaction" | "sendTransaction" | "getTransaction";
/** Testnet's own answers while a refusal was put on its ledger, request by request. */
const recorded = JSON.parse(
  readFileSync(new URL("../../../fixtures/live/refused-2026q3-adv.json", import.meta.url), "utf8"),
) as {
  hash: string;
  answers: Record<
    Exclude<Method, "simulateTransaction"> | "simulate_refused" | "simulate_read",
    { [k: string]: unknown }
  >;
};
const { answers } = recorded;
/** Its answer to a bet of more XLM than the account has. The market calls the token, which refuses. */
const tooMuch = (
  JSON.parse(
    readFileSync(
      new URL("../../../fixtures/live/refused-low-balance.json", import.meta.url),
      "utf8",
    ),
  ) as { simulateTransaction: object }
).simulateTransaction;

const net = writeNetwork({ WRITE_NETWORK: "testnet" });
const live = JSON.parse(
  readFileSync(new URL("../../../deployments/testnet-live.json", import.meta.url), "utf8"),
) as { contracts: { oracle: { id: string }; market: { id: string } } };
const kp = Keypair.random();
const GDP = { series: "US_REAL_GDP_SAAR", period: 20263 };

/**
 * Replays the recording to the calls that a refusal makes, and keeps the envelope that would have
 * been sent.
 */
function replay(over: { refused?: object; final?: object } = {}) {
  const sent: string[] = [];
  vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => {
    const { method, params } = JSON.parse(init.body) as {
      method: Method;
      params: { transaction?: string };
    };
    if (method === "sendTransaction") sent.push(params.transaction!);
    const proposes = method === "simulateTransaction" && calls(params.transaction!) === "propose";
    const result =
      method === "simulateTransaction"
        ? proposes
          ? (over.refused ?? answers.simulate_refused)
          : answers.simulate_read
        : method === "getTransaction"
          ? (over.final ?? answers.getTransaction)
          : answers[method];
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result }));
  });
  const oracle = oracleClient(net, live.contracts.oracle.id, kp);
  const v = {
    label: "ADV",
    value: 50n,
    released_at: 1n,
    doc_sha256: Buffer.alloc(32, 1),
    extractor: Buffer.alloc(32, 2),
    anchor: {
      tier: { tag: "GovAnchored" as const, values: undefined },
      tx_hash: Buffer.alloc(32, 3),
      ledger: 1,
      posted_at: 2n,
    },
  };
  return {
    sent,
    run: () =>
      sendRefused(
        net,
        "change the first print",
        kp,
        oracle.propose({ ...GDP, v, sigs: [] }),
        oracle.period(GDP),
      ),
  };
}

function parse(xdr: string) {
  const tx = TransactionBuilder.fromXDR(xdr, net.passphrase);
  if (tx instanceof FeeBumpTransaction) throw new Error("fee bump");
  const op = tx.operations[0]!;
  if (op.type !== "invokeHostFunction" || op.func.type !== "hostFunctionTypeInvokeContract")
    throw new Error("not a contract call");
  return { tx, op, call: op.func.invokeContract };
}
const calls = (xdr: string) => parse(xdr).call.functionName.toString();

afterEach(() => vi.unstubAllGlobals());

describe("sendRefused", () => {
  it("puts the refusal on the ledger and says why the contract refused", async () => {
    const { sent, run } = replay();
    await expect(run()).resolves.toMatchObject({
      label: "change the first print",
      hash: recorded.hash,
      ledger: answers.getTransaction.ledger,
      refused: "LabelExists",
      explorer: expect.stringContaining(recorded.hash) as string,
    });
    expect(sent).toHaveLength(1);
  });

  it("sends the refused call itself, signed by its sender, with the entries that the read looked at", async () => {
    const { sent, run } = replay();
    await run();
    const { tx, op, call } = parse(sent[0]!);
    expect(call.functionName.toString()).toBe("propose");
    expect(tx.source).toBe(kp.publicKey());
    expect(kp.verify(tx.hash(), tx.signatures[0]!.signature.value)).toBe(true);
    expect(op.auth!.map((a) => a.credentials.type)).toEqual(["sorobanCredentialsSourceAccount"]);
    const envelope = tx.toEnvelope().value as {
      tx: { ext: { value: ConstructorParameters<typeof SorobanDataBuilder>[0] } };
    };
    const uses = new SorobanDataBuilder(envelope.tx.ext.value);
    const read = new SorobanDataBuilder(answers.simulate_read.transactionData as string);
    const keys = (b: SorobanDataBuilder) => b.getReadOnly().map((k) => k.toXDR("base64"));
    expect(keys(uses)).toEqual(keys(read));
    expect(uses.getReadWrite()).toEqual([]);
  });

  it("doesn't send a call that the contract would accept", async () => {
    const { sent, run } = replay({ refused: answers.simulate_read });
    await expect(run()).rejects.toThrow("the contract would accept this call, so it wasn't sent");
    expect(sent).toEqual([]);
  });

  it("claims no refusal when the transaction failed for another reason than the simulation gave", async () => {
    const { run } = replay({
      refused: { ...answers.simulate_refused, error: "HostError: Error(Contract, #9)" },
    });
    await expect(run()).rejects.toThrow(
      `transaction ${recorded.hash} failed with Error(Contract, #4), the simulation with Error(Contract, #9)`,
    );
    const { run: again } = replay({
      final: { ...answers.getTransaction, diagnosticEventsXdr: [] },
    });
    await expect(again()).rejects.toThrow("failed with no reason given");
  });

  it("claims no refusal when the call went through after all", async () => {
    const { run } = replay({ final: { ...answers.getTransaction, status: "SUCCESS" } });
    await expect(run()).rejects.toThrow("ended SUCCESS");
  });
});

describe("read", () => {
  it("names a refusal after the contract that it came from", async () => {
    const refusal = (simulateTransaction: object) => {
      vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => {
        const { method } = JSON.parse(init.body) as { method: Method };
        const result = { ...answers, simulateTransaction }[method];
        return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result }));
      });
      const market = marketClient(net, live.contracts.market.id, kp);
      const side = { tag: "Yes" as const, values: undefined };
      const bet = market.bet({ user: kp.publicKey(), id: 13n, side, amount: 10n ** 15n });
      return read("bet", bet).catch((e: unknown) => e);
    };
    const refused = await refusal(tooMuch);
    expect(refused).toBeInstanceOf(ContractCallError);
    expect(refused).toMatchObject({ what: "bet", contractError: "BalanceError" });
    // The market has an error 10 of its own. Without the events, nothing says that it isn't that.
    expect(await refusal({ ...tooMuch, events: [] })).toMatchObject({
      contractError: "SeriesUnknown",
    });
  });
});
