/** Finds what already happened on chain, for a call whose answer got lost on the way back. */
import type { Net } from "./network";
import { rpcServer } from "./rpc";
import type { TxRecord } from "./tx";

/** The most ledgers a node searches for one request. */
const SPAN = 10_000;
/** The oldest ledgers drop out while we ask, so the last request leaves a few of them out. */
const MARGIN = 100;

/**
 * The events of this kind that the contract emitted, newest first, as far back as the RPC node
 * remembers: a week on testnet. `topics` comes from a client's `…EventFilter`.
 */
export async function* emitted(net: Net, contractId: string, topics: string[]) {
  const server = rpcServer(net);
  const filters = [{ type: "contract" as const, contractIds: [contractId], topics: [topics] }];
  const { latestLedger, oldestLedger } = await server.getHealth();
  // The end of a range is exclusive.
  for (let end = latestLedger + 1; end > oldestLedger + MARGIN; end -= SPAN) {
    const startLedger = Math.max(end - SPAN, oldestLedger + MARGIN);
    const { events } = await server.getEvents({ filters, startLedger, endLedger: end, limit: 100 });
    yield* events.toReversed();
  }
}

/** The newest transaction in which the contract emitted this event, if the node remembers it. */
export async function eventTx(
  net: Net,
  contractId: string,
  topics: string[],
  label: string,
): Promise<TxRecord | undefined> {
  for await (const e of emitted(net, contractId, topics))
    return {
      label,
      hash: e.txHash,
      ledger: e.ledger,
      at: e.ledgerClosedAt,
      explorer: net.explorerTx(e.txHash),
    };
  return undefined;
}
