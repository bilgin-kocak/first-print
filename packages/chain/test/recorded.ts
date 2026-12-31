/** Testnet's own answers while a refusal was put on its ledger, and an envelope as it was sent. */
import { readFileSync } from "node:fs";
import { FeeBumpTransaction, TransactionBuilder } from "@stellar/stellar-sdk";
import { writeNetwork } from "../src";

type Answer = { [k: string]: unknown };

const read = <T>(name: string) =>
  JSON.parse(
    readFileSync(new URL(`../../../fixtures/live/${name}.json`, import.meta.url), "utf8"),
  ) as T;

export const net = writeNetwork({ WRITE_NETWORK: "testnet" });

export type Method =
  "getLedgerEntries" | "simulateTransaction" | "sendTransaction" | "getTransaction";

/** Request by request. */
export const refused = read<{
  hash: string;
  answers: Record<
    Exclude<Method, "simulateTransaction"> | "simulate_refused" | "simulate_read",
    Answer
  >;
}>("refused-2026q3-adv");

/** A replayed answer, from a node that has the last ledger of the recording all along. */
export const upToDate = (result: object) => ({
  ...result,
  latestLedger: refused.answers.getTransaction.latestLedger,
});

/** To a bet of more XLM than the account has. The market calls the token, which refuses. */
export const tooMuch = read<{ simulateTransaction: { error: string; events: string[] } }>(
  "refused-low-balance",
).simulateTransaction;

/** A transaction of ours with its one operation, from the envelope that was sent. */
export function opened(envelope: string) {
  const tx = TransactionBuilder.fromXDR(envelope, net.passphrase);
  if (tx instanceof FeeBumpTransaction) throw new Error("fee bump");
  const op = tx.operations[0]!;
  if (op.type !== "invokeHostFunction") throw new Error(`not a contract's transaction: ${op.type}`);
  return { tx, op };
}
