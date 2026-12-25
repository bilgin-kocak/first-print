/**
 * Mainnet Horizon in memory, with these transactions on the Commerce account,
 * and the parts of SDF's history archive that fixtures/commerce/archive holds.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  COMMERCE_ACCOUNT,
  hexToBytes,
  type HorizonOperation,
  type HorizonTransaction,
  type OfficialPosting,
} from "@first-print/core";
import { SDF_ARCHIVE } from "../src/archive";
import { repoRoot } from "../src/fixtures";

export const HORIZON = "https://horizon.test";

export interface FakeTransaction {
  tx: HorizonTransaction;
  ops: HorizonOperation[];
}

/** An official posting as Horizon has it. `tx` and `op` turn it into something else. */
export function postingRecord(
  p: Pick<OfficialPosting, "tx_hash" | "posted_at" | "memo_hex"> & Partial<OfficialPosting>,
  change: { tx?: Partial<HorizonTransaction>; op?: Partial<HorizonOperation> } = {},
): FakeTransaction {
  const source_account = change.tx?.source_account ?? COMMERCE_ACCOUNT;
  const tx: HorizonTransaction = {
    hash: p.tx_hash,
    ledger: p.ledger ?? 100,
    created_at: p.posted_at,
    source_account,
    source_account_sequence: p.source_sequence ?? "1",
    memo_type: "hash",
    memo: Buffer.from(hexToBytes(p.memo_hex)).toString("base64"),
    successful: true,
    operation_count: 1,
    paging_token: "",
    ...change.tx,
  };
  const payment = {
    type: "payment",
    from: source_account,
    to: COMMERCE_ACCOUNT,
    asset_type: "native",
    amount: p.amount ?? "0.0000001",
  };
  return {
    tx,
    ops: [
      { id: `${tx.hash}-1`, transaction_hash: tx.hash, source_account, ...payment, ...change.op },
    ],
  };
}

export class FakeHorizon {
  /** Every address that was asked for, in order. */
  readonly asked: string[] = [];

  /** `sequence` is the account's own count of the transactions it has sent. */
  constructor(
    readonly transactions: FakeTransaction[] = [],
    private readonly o: { pageSize?: number; sequence?: string } = {},
  ) {}

  /** For `vi.stubGlobal("fetch", …)`. `elsewhere` answers for every other server. */
  fetch(
    elsewhere: (url: string, init?: RequestInit) => Response | Promise<Response> = () =>
      new Response("not found", { status: 404 }),
  ) {
    return async (input: string, init?: RequestInit): Promise<Response> => {
      this.asked.push(input);
      if (input.startsWith(`${HORIZON}/`)) return this.answer(new URL(input));
      if (input.startsWith(`${SDF_ARCHIVE}/`)) return archived(input.slice(SDF_ARCHIVE.length + 1));
      return elsewhere(input, init);
    };
  }

  private answer(url: URL): Response {
    const [collection, id, part] = url.pathname.split("/").slice(1);
    if (!collection) {
      return Response.json({
        horizon_version: "test",
        core_version: "test",
        current_protocol_version: 27,
        history_elder_ledger: 1,
        history_latest_ledger: 2,
      });
    }
    if (collection === "transactions") {
      const found = this.transactions.find((t) => t.tx.hash === id);
      if (!found) return new Response("not found", { status: 404 });
      return part ? this.page(url, found.ops) : Response.json(found.tx);
    }
    if (id !== COMMERCE_ACCOUNT) return new Response("not found", { status: 404 });
    if (!part) return Response.json({ sequence: this.o.sequence ?? "1" });
    const oldestFirst = [...this.transactions].sort((a, b) =>
      a.tx.created_at.localeCompare(b.tx.created_at),
    );
    const records =
      part === "operations"
        ? oldestFirst.flatMap(({ tx, ops }) => ops.map((op) => ({ ...op, transaction: tx })))
        : oldestFirst.map(({ tx }) => tx);
    return this.page(url, url.searchParams.get("order") === "desc" ? records.reverse() : records);
  }

  /** Like the real one, it always names a next page. The one after the last is empty. */
  private page(url: URL, records: readonly unknown[]): Response {
    const from = Number(url.searchParams.get("cursor") ?? 0);
    const until = from + (this.o.pageSize ?? 2);
    const next = new URL(url);
    next.searchParams.set("cursor", String(until));
    return Response.json({
      _embedded: { records: records.slice(from, until) },
      _links: { next: { href: next.href } },
    });
  }
}

function archived(path: string): Response {
  try {
    return new Response(readFileSync(join(repoRoot(), "fixtures/commerce/archive", path)));
  } catch {
    return new Response("not found", { status: 404 });
  }
}
