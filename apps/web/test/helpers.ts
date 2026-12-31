import { readFileSync } from "node:fs";
import { join } from "node:path";
import { TransactionFailedError } from "@first-print/chain/tx";
import { COMMERCE_ACCOUNT } from "@first-print/core";
import { screen } from "@testing-library/react";
import { Keypair } from "@stellar/stellar-sdk";
import { vi } from "vitest";
import { POSTINGS, type Posting } from "../src/data";
import { keepAccount } from "../src/test-account";

export const ROOT = join(import.meta.dirname, "../../..");

/** Opens a fold by its title. Its content can't be found by role while it is closed. */
export function openFold(title: string): HTMLDetailsElement {
  const fold = screen.getByRole("heading", { name: title }).closest("details")!;
  fold.open = true;
  return fold;
}

export function fixturePdf(file: string): Uint8Array<ArrayBuffer> {
  return new Uint8Array(readFileSync(join(ROOT, "fixtures/bea", file)));
}

export function posting(txPrefix: string): Posting {
  const p = POSTINGS.find((x) => x.tx_hash.startsWith(txPrefix));
  if (!p) throw new Error(`no committed posting ${txPrefix}`);
  return p;
}

/** Horizon's transaction and operations records for a posting, shaped like the real API. */
export function horizonRecords(p: Posting, overrides: { source?: string; to?: string } = {}) {
  const source = overrides.source ?? COMMERCE_ACCOUNT;
  const tx = {
    hash: p.tx_hash,
    ledger: p.ledger,
    created_at: p.posted_at,
    source_account: source,
    source_account_sequence: "1",
    memo_type: "hash",
    memo: Buffer.from(p.memo_hex, "hex").toString("base64"),
    successful: true,
    operation_count: 1,
    paging_token: "1",
  };
  const ops = {
    _embedded: {
      records: [
        {
          id: "1",
          type: "payment",
          transaction_hash: p.tx_hash,
          source_account: source,
          from: source,
          to: overrides.to ?? source,
          asset_type: "native",
          amount: "0.0001000",
          transaction_successful: true,
        },
      ],
    },
  };
  return { tx, ops };
}

type Route = (url: string) => Response | undefined;

/** Replaces global fetch with a router; unknown URLs answer 404 so nothing reaches the network. */
export function mockFetch(...routes: Route[]) {
  const fn = vi.fn(async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    for (const r of routes) {
      const res = r(url);
      if (res) return res;
    }
    return new Response("not found", { status: 404 });
  });
  vi.stubGlobal("fetch", fn);
  return fn;
}

export const json = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });

export const bytes = (b: Uint8Array) =>
  new Response(b.slice().buffer, { status: 200, headers: { "content-type": "application/pdf" } });

/** Routes for a PDF and its posting on Horizon. */
export function postingRoutes(
  file: string,
  pdf: Uint8Array,
  p: Posting,
  overrides?: { source?: string; to?: string },
): Route[] {
  const { tx, ops } = horizonRecords(p, overrides);
  return [
    (u) => (u.endsWith(`pdf/${file}`) ? bytes(pdf) : undefined),
    (u) => (u.includes(`/transactions/${p.tx_hash}/operations`) ? json(ops) : undefined),
    (u) => (u.endsWith(`/transactions/${p.tx_hash}`) ? json(tx) : undefined),
  ];
}

/** Does `work` once and loses its answer, as a network that drops a reply does. */
export const losing = <A extends unknown[], T>(work: (...a: A) => Promise<T>) => {
  let first = true;
  return async (...a: A): Promise<T> => {
    const v = await work(...a);
    if (!first) return v;
    first = false;
    throw new TransactionFailedError("call", "h-lost", "NOT_FOUND");
  };
};
/** Fails once and works from then on. */
export const later = <A extends unknown[], T>(e: Error, work: (...a: A) => Promise<T>) => {
  let first = true;
  return async (...a: A): Promise<T> => {
    if (!first) return work(...a);
    first = false;
    throw e;
  };
};

/** Starts a test with a browser that has no account, also none that it refused to store before. */
export function noAccount(): void {
  keepAccount(Keypair.random());
  window.localStorage.clear();
  window.location.hash = "";
}
