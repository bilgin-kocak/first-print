/** The transactions that no contract client makes, against testnet's recorded answers. */
import { sha256Hex } from "@first-print/core";
import { Asset, Keypair, Operation, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  TransactionFailedError,
  ensureNativeSac,
  nativeSac,
  sendOperations,
  uploadWasm,
} from "../src";
import { type Method, net, opened, refused, upToDate } from "./recorded";

const { answers, hash } = refused;
const kp = Keypair.random();
const code = new TextEncoder().encode("contract code");

/** A node whose ledger has our account, and the asked contract only if it's `deployed`. */
function node(over: { deployed?: boolean; sent?: object; final?: object } = {}) {
  const sent: string[] = [];
  vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => {
    const { method, params } = JSON.parse(init.body) as {
      method: Method;
      params: { keys?: string[]; transaction?: string };
    };
    if (method === "sendTransaction") sent.push(params.transaction!);
    const about =
      method === "getLedgerEntries" && xdr.LedgerKey.fromXDR(params.keys![0]!, "base64").type;
    const result = {
      getLedgerEntries:
        about === "account" || over.deployed
          ? answers.getLedgerEntries
          : { ...answers.getLedgerEntries, entries: [] },
      simulateTransaction: answers.simulate_read,
      sendTransaction: over.sent ?? answers.sendTransaction,
      getTransaction: over.final ?? { ...answers.getTransaction, status: "SUCCESS" },
    }[method];
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: upToDate(result) }));
  });
  return sent;
}

afterEach(() => vi.unstubAllGlobals());

describe("uploadWasm", () => {
  const upload = () => uploadWasm(net, kp, code, "upload oracle wasm");

  it("sends the code, signed by its sender, and says where it went", async () => {
    const sent = node();
    await expect(upload()).resolves.toMatchObject({
      wasmHash: sha256Hex(code),
      record: { label: "upload oracle wasm", hash, ledger: answers.getTransaction.ledger },
    });
    expect(sent).toHaveLength(1);
    const { tx, op } = opened(sent[0]!);
    expect(kp.verify(tx.hash(), tx.signatures[0]!.signature.value)).toBe(true);
    expect(op.func).toMatchObject({ type: "hostFunctionTypeUploadContractWasm" });
    expect(new Uint8Array(op.func.value as Uint8Array)).toEqual(code);
  });

  it("claims no upload when the network didn't take the transaction, or it failed", async () => {
    const unknown = { ...answers.getTransaction, status: "NOT_FOUND" };
    node({ sent: { ...answers.sendTransaction, status: "ERROR" }, final: unknown });
    await expect(upload()).rejects.toThrow('upload oracle wasm: send failed "ERROR"');
    node({ final: answers.getTransaction });
    const e = await upload().catch((x: unknown) => x);
    expect(e).toBeInstanceOf(TransactionFailedError);
    expect(e).toMatchObject({ hash, status: "FAILED" });
  });
});

describe("sendOperations", () => {
  const made = Keypair.random();
  const make = () =>
    sendOperations(
      net,
      "make an account",
      kp,
      [
        Operation.createAccount({ destination: made.publicKey(), startingBalance: "2" }),
        Operation.changeTrust({
          asset: new Asset("USDC", kp.publicKey()),
          source: made.publicKey(),
        }),
      ],
      [made],
    );

  it("sends them all in one transaction, signed by everyone they act for", async () => {
    const sent = node();
    expect(await make()).toMatchObject({ label: "make an account", hash });
    expect(sent).toHaveLength(1);
    const tx = TransactionBuilder.fromXDR(sent[0]!, net.passphrase);
    expect(tx.operations.map((op) => op.type)).toEqual(["createAccount", "changeTrust"]);
    for (const [i, signer] of [kp, made].entries())
      expect(signer.verify(tx.hash(), tx.signatures[i]!.signature.value)).toBe(true);
  });

  it("names the transaction when one of them fails on the ledger", async () => {
    node({ final: answers.getTransaction });
    await expect(make()).rejects.toMatchObject({ hash, status: "FAILED" });
  });
});

describe("ensureNativeSac", () => {
  it("deploys the native asset's contract only where the network doesn't have it", async () => {
    const none = node({ deployed: true });
    expect(await ensureNativeSac(net, kp)).toEqual({ id: nativeSac(net) });
    expect(none).toEqual([]);

    const sent = node();
    expect(await ensureNativeSac(net, kp)).toMatchObject({
      id: nativeSac(net),
      record: { label: "deploy the native XLM asset contract", hash },
    });
    expect(sent.map((x) => opened(x).op.func.type)).toEqual(["hostFunctionTypeCreateContract"]);
  });
});
