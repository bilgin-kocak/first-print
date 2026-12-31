import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Keypair, SorobanDataBuilder, xdr } from "@stellar/stellar-sdk";
import { ContractCallError, marketClient, oracleClient, read, sendRefused } from "../src";
import { type Method, net, opened, refused as recorded, tooMuch, upToDate } from "./recorded";

const { answers } = recorded;
const live = JSON.parse(
  readFileSync(new URL("../../../deployments/testnet-live.json", import.meta.url), "utf8"),
) as { contracts: { oracle: { id: string }; market: { id: string } } };
const kp = Keypair.random();
const GDP = { series: "US_REAL_GDP_SAAR", period: 20263 };

/**
 * Replays the recording to the calls that a refusal makes, and keeps the envelope that would have
 * been sent.
 */
function replay(over: { refused?: object; sent?: object; final?: object; second?: object } = {}) {
  let reads = 0;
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
          : reads++ && over.second
            ? over.second
            : answers.simulate_read
        : method === "getTransaction"
          ? (over.final ?? answers.getTransaction)
          : method === "sendTransaction"
            ? (over.sent ?? answers.sendTransaction)
            : answers[method];
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: upToDate(result) }));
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
        ...(over.second ? [oracle.attestors()] : []),
      ),
  };
}

function parse(envelope: string) {
  const { tx, op } = opened(envelope);
  if (op.func.type !== "hostFunctionTypeInvokeContract") throw new Error("not a contract call");
  return { tx, op, call: op.func.invokeContract };
}
const calls = (envelope: string) => parse(envelope).call.functionName.toString();

/** What a transaction says that it looks at. */
function footprint(envelope: string): SorobanDataBuilder {
  const { value } = parse(envelope).tx.toEnvelope() as {
    value: { tx: { ext: { value: ConstructorParameters<typeof SorobanDataBuilder>[0] } } };
  };
  return new SorobanDataBuilder(value.tx.ext.value);
}
const recordedRead = () => new SorobanDataBuilder(answers.simulate_read.transactionData as string);
const entries = (b: SorobanDataBuilder) => b.getReadOnly().map((k) => k.toXDR("base64"));

/** A recorded event, with another error in it. */
function withError(recordedEvent: string, error: xdr.ScError): string {
  const { inSuccessfulContractCall, event } = xdr.DiagnosticEvent.fromXDR(recordedEvent, "base64");
  const { topics, data } = event.body.v0;
  const v0 = new xdr.ContractEventV0({ topics: [topics[0]!, xdr.ScVal.scvError(error)], data });
  return new xdr.DiagnosticEvent({
    inSuccessfulContractCall,
    event: new xdr.ContractEvent({ ...event, body: xdr.ContractEventBody.v0(v0) }),
  }).toXDR("base64");
}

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
    expect(entries(footprint(sent[0]!))).toEqual(entries(recordedRead()));
    expect(footprint(sent[0]!).getReadWrite()).toEqual([]);
  });

  it("borrows from several reads, and names an entry that they share only once", async () => {
    const [shared, ...others] = recordedRead().getReadOnly();
    // The second read needs the first entry of the other one, and the sender's account.
    const own = xdr.LedgerKey.account(new xdr.LedgerKeyAccount({ accountId: kp.xdrAccountId() }));
    const { sent, run } = replay({
      second: {
        ...answers.simulate_read,
        transactionData: recordedRead().setFootprint([shared!], [own]).build().toXDR("base64"),
      },
    });
    await run();
    expect(entries(footprint(sent[0]!))).toEqual(
      [shared!, ...others, own].map((k) => k.toXDR("base64")),
    );
    expect(footprint(sent[0]!).getReadWrite()).toEqual([]);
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

  it("claims no refusal when the call went through after all, or never got into a ledger", async () => {
    const { run } = replay({ final: { ...answers.getTransaction, status: "SUCCESS" } });
    await expect(run()).rejects.toThrow("ended SUCCESS");
    const { run: again } = replay({
      sent: { ...answers.sendTransaction, status: "ERROR" },
      final: { ...answers.getTransaction, status: "NOT_FOUND" },
    });
    await expect(again()).rejects.toThrow('change the first print: send failed "ERROR"');
  });

  it("gives the host's own words when it wasn't the contract that refused", async () => {
    const events = answers.getTransaction.diagnosticEventsXdr as string[];
    const forged = xdr.ScError.sceCrypto(xdr.ScErrorCode.scecInvalidInput);
    const { run } = replay({
      refused: { ...answers.simulate_refused, error: "HostError: Error(Crypto, InvalidInput)" },
      // The third of the recorded events says how the call ended.
      final: { ...answers.getTransaction, diagnosticEventsXdr: [withError(events[2]!, forged)] },
    });
    await expect(run()).resolves.toMatchObject({ refused: "Error(Crypto, InvalidInput)" });
  });
});

describe("read", () => {
  /** A bet whose simulation gave this answer. */
  const bet = (simulateTransaction: object) => {
    vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => {
      const { method } = JSON.parse(init.body) as { method: Method };
      const result = { ...answers, simulateTransaction }[method];
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: upToDate(result) }));
    });
    const market = marketClient(net, live.contracts.market.id, kp);
    const side = { tag: "Yes" as const, values: undefined };
    return market.bet({ user: kp.publicKey(), id: 13n, side, amount: 10n ** 15n });
  };
  /** What our reader makes of it. */
  const refusal = (answer: object) => read("bet", bet(answer)).catch((e: unknown) => e);

  it("names a refusal after the contract that it came from", async () => {
    const refused = await refusal(tooMuch);
    expect(refused).toBeInstanceOf(ContractCallError);
    expect(refused).toMatchObject({ what: "bet", contractError: "BalanceError" });
    // The market has an error 10 of its own. Without the events, nothing says that it isn't that.
    expect(await refusal({ ...tooMuch, events: [] })).toMatchObject({
      contractError: "SeriesUnknown",
    });
  });

  it("names it in a browser too, where Node's Buffer is missing", async () => {
    const simulated = await bet(tooMuch);
    vi.stubGlobal("Buffer", undefined);
    const refused = read("bet", Promise.resolve(simulated));
    await expect(refused).rejects.toMatchObject({ contractError: "BalanceError" });
  });

  it("isn't misled by another error, which the market lived with", async () => {
    // The third of the recorded events is the token's.
    const events = tooMuch.events.with(
      2,
      withError(tooMuch.events[2]!, xdr.ScError.sceContract(3)),
    );
    expect(await refusal({ ...tooMuch, events })).toMatchObject({ contractError: "SeriesUnknown" });
  });

  it("passes on what isn't a contract's refusal as it came", async () => {
    const e = await refusal({ ...tooMuch, error: "HostError: Error(Budget, ExceededLimit)" });
    expect(e).not.toBeInstanceOf(ContractCallError);
    expect(String(e)).toContain("Error(Budget, ExceededLimit)");
  });
});
