/** What the page needs from the network to send storm aid. Tests stand in for it. */
import type { Outcome, Terms } from "@first-print/bindings/aid";
import { TOKEN_ERRORS, aidClient } from "@first-print/chain/clients";
import {
  fund,
  ledgerTime,
  nativeSac,
  read,
  registerErrorNames,
  rpcServer,
  send,
  sendOperations,
} from "@first-print/chain/tx";
import { xlm } from "@first-print/core";
import { Asset, Keypair, Operation, rpc, xdr } from "@stellar/stellar-sdk";
import { idOf, netOf, readPeriod } from "./chain";
import { TEST_USDC } from "./config";
import type { Deployment } from "./data";
import { transfersOf, type Transfer } from "./horizon";

/** What the aid is paid in: test USDC, or test XLM while nobody sells any. */
export type Coin = "USDC" | "XLM";

export interface AidChain {
  oracle: string;
  /** The coins' contracts. */
  tokens: Record<Coin, string>;
  /** Close time of the latest ledger, in unix seconds. The visitor's clock may be wrong. */
  ledgerTime(): Promise<number>;
  /** The versions of a period that nobody can challenge any more, by their labels. */
  finalLabels(series: string, period: number): Promise<string[]>;
  fund(publicKey: string): Promise<void>;
  /**
   * Makes an account that can hold the coin for each of `people`, and gets the sender `total` of
   * it: all in one transaction.
   */
  prepare(kp: Keypair, people: readonly Keypair[], coin: Coin, total: bigint): Promise<string>;
  open(kp: Keypair, terms: Terms): Promise<{ id: bigint; tx: string }>;
  pay(kp: Keypair, id: bigint): Promise<{ outcomes: readonly Outcome[]; tx: string }>;
  outcomes(id: bigint): Promise<readonly Outcome[]>;
  /** What each account got of the coin since `prepare`. Nothing for one that isn't there. */
  received(coin: Coin, accounts: readonly string[]): Promise<Array<bigint | undefined>>;
  /** What a transaction moved. It comes from Horizon, not from the node that took it. */
  transfers(tx: string): Promise<Transfer[]>;
  /** What the network charged for a transaction, in stroops. */
  fee(tx: string): Promise<bigint>;
  sleep(ms: number): Promise<void>;
}

/** What a new account starts with, in stroops: its reserve, with one other asset, is 1.5 XLM. */
const START = 20_000_000n;
/** The most to pay for one USDC, in XLM. In December 2026 it cost 0.73 on testnet. */
const MOST = 10n;

/** The aid contract of `d`, or another one on its network. */
export function aidChain(d: Deployment, contractId = idOf(d, "aid")): AidChain {
  const net = netOf(d);
  const usdc = new Asset(TEST_USDC.code, TEST_USDC.issuer);
  const tokens = { USDC: usdc.contractId(net.passphrase), XLM: nativeSac(net) };
  registerErrorNames(tokens.USDC, TOKEN_ERRORS);
  const client = (kp?: Keypair) => aidClient(net, contractId, kp);

  /** Where the ledger keeps what an account has of the coin. */
  const purse = (coin: Coin, account: string) => {
    const accountId = Keypair.fromPublicKey(account).xdrAccountId();
    return coin === "XLM"
      ? xdr.LedgerKey.account(new xdr.LedgerKeyAccount({ accountId }))
      : xdr.LedgerKey.trustline(
          new xdr.LedgerKeyTrustLine({ accountId, asset: usdc.toTrustLineXdrObject() }),
        );
  };
  const inside = (entry: xdr.LedgerEntryData): bigint | undefined =>
    entry.type === "trustline"
      ? entry.value.balance
      : entry.type === "account"
        ? entry.value.balance - START
        : undefined;

  const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

  return {
    oracle: d.contracts.oracle.id,
    tokens,
    ledgerTime: () => ledgerTime(net),
    finalLabels: async (series, period) =>
      (await readPeriod(d, series, period)).vintages
        .filter((v) => v.status.tag === "Final")
        .map((v) => v.input.label),
    fund: async (pk) => {
      await fund(net, pk, { attempts: 4, delayMs: 2_000 });
    },
    prepare: async (kp, people, coin, total) => {
      const make = people.map((p) =>
        Operation.createAccount({ destination: p.publicKey(), startingBalance: xlm(START) }),
      );
      const buy = [
        ...[kp, ...people].map((p) =>
          Operation.changeTrust({ asset: usdc, source: p.publicKey() }),
        ),
        Operation.pathPaymentStrictReceive({
          sendAsset: Asset.native(),
          sendMax: xlm(total * MOST),
          destination: kp.publicKey(),
          destAsset: usdc,
          destAmount: xlm(total),
        }),
      ];
      const sent =
        coin === "USDC"
          ? sendOperations(net, "make accounts, buy USDC", kp, [...make, ...buy], people)
          : sendOperations(net, "make accounts", kp, make);
      return (await sent).hash;
    },
    open: async (kp, terms) => {
      const r = await send(net, "open", client(kp).open({ terms }));
      return { id: r.result, tx: r.record.hash };
    },
    pay: async (kp, id) => {
      const r = await send(net, "pay", client(kp).pay({ id }));
      return { outcomes: r.result, tx: r.record.hash };
    },
    outcomes: async (id) => (await read("aid", client().aid({ id }))).outcomes,
    received: async (coin, accounts) => {
      const keys = accounts.map((a) => purse(coin, a));
      const { entries } = await rpcServer(net).getLedgerEntries(...keys);
      const held = new Map(entries.map((e) => [e.key.toXDR("base64"), inside(e.val)]));
      return keys.map((k) => held.get(k.toXDR("base64")));
    },
    fee: async (tx) => {
      const got = await rpcServer(net).pollTransaction(tx);
      if (got.status !== rpc.Api.GetTransactionStatus.SUCCESS)
        throw new Error(`no node shows transaction ${tx}`);
      return got.resultXdr.feeCharged;
    },
    transfers: (tx) => transfersOf(tx, net.horizonUrl, sleep),
    sleep,
  };
}
