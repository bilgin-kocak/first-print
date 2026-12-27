/**
 * Errors in words a visitor can use. The errors' own texts carry addresses, whole keys and JSON, so
 * those go to the console only.
 */
import { ContractCallError, FriendbotError, TransactionFailedError } from "@first-print/chain/tx";
import { HorizonNotFound } from "./horizon";

/** A figure that can still be challenged. Nothing should be sold on it. */
export class NotFinal extends Error {}

/** What went wrong, to stand inside a sentence. */
export function trouble(e: unknown): string {
  console.warn(e);
  if (e instanceof FriendbotError) return "friendbot, which makes the test accounts, didn’t answer";
  if (e instanceof ContractCallError) return `the contract answered ${e.contractError}`;
  if (e instanceof TransactionFailedError && e.status === "FAILED")
    return "the transaction failed on the ledger";
  if (e instanceof NotFinal) return "one of these figures isn’t final on the oracle yet";
  if (e instanceof HorizonNotFound) return "Horizon has no record of that transaction";
  return "the network gave no clear answer";
}

/**
 * True if a call may have gone through all the same, because nobody has seen what became of it. An
 * error of the network counts too: it doesn't say whether the call had been sent by then.
 */
export function unclear(e: unknown): boolean {
  if (e instanceof TransactionFailedError) return e.status !== "FAILED";
  return !(e instanceof FriendbotError || e instanceof ContractCallError || e instanceof NotFinal);
}
