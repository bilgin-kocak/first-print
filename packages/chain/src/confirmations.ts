/** Which runs on GitHub have shown figures to a witness (contracts/witness), and whose they were. */
import type { ConfirmedEvent } from "@first-print/bindings/witness";
import { witnessClient } from "./clients";
import { emitted } from "./events";
import type { Net } from "./network";
import type { ConfirmationRecord } from "./records";

/**
 * The runs that confirmed something, oldest first, as far back as the RPC node remembers. With
 * `known`, only those since the newest one that is in it.
 */
export async function confirmations(
  net: Net,
  contract: string,
  known: readonly ConfirmationRecord[] = [],
): Promise<ConfirmationRecord[]> {
  const client = witnessClient(net, contract);
  const seen = new Set(known.map((c) => c.tx));
  const found: ConfirmationRecord[] = [];
  for await (const e of emitted(net, contract, client.confirmedEventFilter())) {
    if (seen.has(e.txHash)) break;
    const event = client.parseEvent(e.topic, e.value) as ConfirmedEvent;
    const { run, claims } = event.data;
    found.push({
      repository: run!.repository,
      run: run!.id.toString(),
      figures: claims!.length,
      at: e.ledgerClosedAt,
      tx: e.txHash,
    });
  }
  return found.reverse();
}

export interface ConfirmingAccount {
  /** Its name on GitHub. */
  name: string;
  /** How many figures its runs have confirmed, in whatever repository. */
  figures: number;
  last: ConfirmationRecord;
}

/** The accounts whose runs have confirmed something, the first of them first. */
export function confirmingAccounts(all: readonly ConfirmationRecord[]): ConfirmingAccount[] {
  const found = new Map<string, ConfirmingAccount>();
  for (const last of all) {
    const name = last.repository.split("/")[0]!;
    const figures = (found.get(name)?.figures ?? 0) + last.figures;
    found.set(name, { name, figures, last });
  }
  return [...found.values()];
}
