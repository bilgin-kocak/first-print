// @vitest-environment node
/** The one transaction that makes the families' accounts, and what the ledger says they hold. */
import { Keypair, type xdr } from "@stellar/stellar-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";
import type * as Tx from "@first-print/chain/tx";
import { aidChain } from "../src/aid-chain";
import { TEST_USDC } from "../src/config";
import type { Deployment } from "../src/data";
import { live } from "./live";

const { sendOperations, rpcServer } = vi.hoisted(() => ({
  sendOperations:
    vi.fn<
      (
        net: unknown,
        label: string,
        kp: Keypair,
        ops: readonly xdr.Operation[],
        cosigners?: readonly Keypair[],
      ) => Promise<{ hash: string }>
    >(),
  rpcServer: vi.fn(),
}));
vi.mock("@first-print/chain/tx", async (original) => ({
  ...(await original<typeof Tx>()),
  sendOperations,
  rpcServer,
}));

const deployment: Deployment = {
  ...live,
  contracts: { ...live.contracts, aid: { id: live.contracts.oracle.id, deploy_tx: "d" } },
};
const chain = aidChain(deployment);
const fund = Keypair.random();
const people = [Keypair.random(), Keypair.random()];
const USDC = 10_000_000n;

afterEach(() => vi.clearAllMocks());

const sent = () => {
  const [, , kp, operations, cosigners = []] = sendOperations.mock.calls[0]!;
  return { kp, cosigners, operations, kinds: operations.map((o) => o.body.type) };
};

describe("aidChain", () => {
  it("makes the accounts and buys the USDC in one transaction that all of them sign", async () => {
    sendOperations.mockResolvedValue({ hash: "t1" });
    expect(await chain.prepare(fund, people, "USDC", 200n * USDC)).toBe("t1");
    const { kp, cosigners, operations, kinds } = sent();
    expect(kp).toBe(fund);
    expect(cosigners).toBe(people);
    expect(kinds).toEqual([
      "createAccount",
      "createAccount",
      "changeTrust",
      "changeTrust",
      "changeTrust",
      "pathPaymentStrictReceive",
    ]);
    const buy = operations.at(-1)!.body;
    if (buy.type !== "pathPaymentStrictReceive") throw new Error("not the purchase");
    expect(buy.value).toMatchObject({ destAmount: 200n * USDC, sendMax: 2_000n * USDC });
    const start = operations[0]!.body;
    if (start.type !== "createAccount") throw new Error("not an account");
    expect(start.value.startingBalance).toBe(20_000_000n);
  });

  it("only makes the accounts when the aid is paid in XLM", async () => {
    sendOperations.mockResolvedValue({ hash: "t2" });
    expect(await chain.prepare(fund, people, "XLM", 200n * USDC)).toBe("t2");
    const { kp, cosigners, kinds } = sent();
    expect(kp).toBe(fund);
    expect(cosigners).toEqual([]);
    expect(kinds).toEqual(["createAccount", "createAccount"]);
  });

  it("reads what each account got, whatever order the ledger answers in", async () => {
    const accounts = [...people, fund].map((p) => p.publicKey());
    /** The last account isn't there yet, and the others come in the wrong order. */
    const ledger = (type: "trustline" | "account", balances: bigint[]) =>
      rpcServer.mockReturnValue({
        getLedgerEntries: async (...keys: xdr.LedgerKey[]) => ({
          entries: balances
            .map((balance, i) => ({ key: keys[i]!, val: { type, value: { balance } } }))
            .reverse(),
        }),
      });
    ledger("trustline", [10n * USDC, 0n]);
    expect(await chain.received("USDC", accounts)).toEqual([10n * USDC, 0n, undefined]);
    // An account's XLM includes the 2 that it started with.
    ledger("account", [12n * USDC, 2n * USDC]);
    expect(await chain.received("XLM", accounts)).toEqual([10n * USDC, 0n, undefined]);
  });

  it("reads the fee of a payment, and doesn't invent one that no node shows", async () => {
    const answer = { status: "SUCCESS", resultXdr: { feeCharged: 39_709n } };
    rpcServer.mockReturnValue({ pollTransaction: async () => answer });
    expect(await chain.fee("t")).toBe(39_709n);
    rpcServer.mockReturnValue({ pollTransaction: async () => ({ status: "NOT_FOUND" }) });
    await expect(chain.fee("t")).rejects.toThrow("no node shows transaction t");
  });

  it("knows both coins by their contracts", () => {
    expect(chain.tokens.USDC).toBe("CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA");
    expect(chain.tokens.XLM).toMatch(/^C[A-Z2-7]{55}$/);
    expect(TEST_USDC.issuer).toMatch(/^G/);
  });
});
