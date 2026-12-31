import { Client as AidClient, Error as AidErrors } from "@first-print/bindings/aid";
import { Client as CoverClient, Error as CoverErrors } from "@first-print/bindings/cover";
import { Client as FeedClient, Error as FeedErrors } from "@first-print/bindings/feed";
import { Client as MarketClient, Error as MarketErrors } from "@first-print/bindings/market";
import { Client as NoteClient, Error as NoteErrors } from "@first-print/bindings/note";
import { Client as OracleClient, Error as OracleErrors } from "@first-print/bindings/oracle";
import { Client as SwapClient, Error as SwapErrors } from "@first-print/bindings/swap";
import { Client as WitnessClient, Error as WitnessErrors } from "@first-print/bindings/witness";
import type { Keypair } from "@stellar/stellar-sdk";
import type { Net } from "./network";
import { clientOptions, nativeSac, registerErrorNames, type ErrorNames } from "./tx";

export {
  AidClient,
  CoverClient,
  FeedClient,
  MarketClient,
  NoteClient,
  OracleClient,
  SwapClient,
  WitnessClient,
};

/** How the contract of a Stellar asset refuses a transfer. Our contracts pass that on. */
export const TOKEN_ERRORS: ErrorNames = {
  6: { message: "AccountMissingError" },
  10: { message: "BalanceError" },
  11: { message: "BalanceDeauthorizedError" },
  13: { message: "TrustlineMissingError" },
};

/** Options for a client of the contract, whose refusals we then know by name. */
function optionsFor(net: Net, contractId: string, errors: ErrorNames, kp?: Keypair) {
  registerErrorNames(contractId, errors);
  registerErrorNames(nativeSac(net), TOKEN_ERRORS);
  return { contractId, ...clientOptions(net, kp) };
}

export const oracleClient = (net: Net, contractId: string, kp?: Keypair) =>
  new OracleClient(optionsFor(net, contractId, OracleErrors, kp));

export const marketClient = (net: Net, contractId: string, kp?: Keypair) =>
  new MarketClient(optionsFor(net, contractId, MarketErrors, kp));

export const feedClient = (net: Net, contractId: string, kp?: Keypair) =>
  new FeedClient(optionsFor(net, contractId, FeedErrors, kp));

export const witnessClient = (net: Net, contractId: string, kp?: Keypair) =>
  new WitnessClient(optionsFor(net, contractId, WitnessErrors, kp));

export const noteClient = (net: Net, contractId: string, kp?: Keypair) =>
  new NoteClient(optionsFor(net, contractId, NoteErrors, kp));

export const swapClient = (net: Net, contractId: string, kp?: Keypair) =>
  new SwapClient(optionsFor(net, contractId, SwapErrors, kp));

export const coverClient = (net: Net, contractId: string, kp?: Keypair) =>
  new CoverClient(optionsFor(net, contractId, CoverErrors, kp));

export const aidClient = (net: Net, contractId: string, kp?: Keypair) =>
  new AidClient(optionsFor(net, contractId, AidErrors, kp));
