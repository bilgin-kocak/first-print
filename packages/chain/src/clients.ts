import { Client as FeedClient, Error as FeedErrors } from "@first-print/bindings/feed";
import { Client as MarketClient, Error as MarketErrors } from "@first-print/bindings/market";
import { Client as NoteClient, Error as NoteErrors } from "@first-print/bindings/note";
import { Client as OracleClient, Error as OracleErrors } from "@first-print/bindings/oracle";
import { Client as SwapClient, Error as SwapErrors } from "@first-print/bindings/swap";
import type { Keypair } from "@stellar/stellar-sdk";
import type { Net } from "./network";
import { clientOptions, registerErrorNames } from "./tx";

export { FeedClient, MarketClient, NoteClient, OracleClient, SwapClient };

export function oracleClient(net: Net, contractId: string, kp?: Keypair): OracleClient {
  registerErrorNames(contractId, OracleErrors);
  return new OracleClient({ contractId, ...clientOptions(net, kp) });
}

export function marketClient(net: Net, contractId: string, kp?: Keypair): MarketClient {
  registerErrorNames(contractId, MarketErrors);
  return new MarketClient({ contractId, ...clientOptions(net, kp) });
}

export function feedClient(net: Net, contractId: string, kp?: Keypair): FeedClient {
  registerErrorNames(contractId, FeedErrors);
  return new FeedClient({ contractId, ...clientOptions(net, kp) });
}

export function noteClient(net: Net, contractId: string, kp?: Keypair): NoteClient {
  registerErrorNames(contractId, NoteErrors);
  return new NoteClient({ contractId, ...clientOptions(net, kp) });
}

export function swapClient(net: Net, contractId: string, kp?: Keypair): SwapClient {
  registerErrorNames(contractId, SwapErrors);
  return new SwapClient({ contractId, ...clientOptions(net, kp) });
}
