/** Read-only contract calls (simulation only: no signatures, no fees). Only open-market.ts and attack.ts send transactions. */
import { Client as FeedClient } from "@first-print/bindings/feed";
import { Client as MarketClient, type Market } from "@first-print/bindings/market";
import { Client as NoteClient } from "@first-print/bindings/note";
import { Client as OracleClient, type PeriodState, type Policy, type Resolution, type Vintage } from "@first-print/bindings/oracle";
import { rpcServer } from "@first-print/chain/tx";
import { effectiveStatus, type Status } from "@first-print/core";
import { rpcUrl } from "./config";
import type { Deployment } from "./data";

function options(d: Deployment, contractId: string) {
  const node = { rpcUrl: rpcUrl(d), allowHttp: rpcUrl(d).startsWith("http://") };
  return { contractId, networkPassphrase: d.network_passphrase, ...node, server: rpcServer(node) };
}

interface ResultLike<T> {
  isErr(): boolean;
  unwrap(): T;
  unwrapErr(): { message?: string };
}

function unwrap<T>(what: string, r: ResultLike<T>): T {
  if (r.isErr()) throw new Error(`${what}: ${r.unwrapErr().message || "contract error"}`);
  return r.unwrap();
}

export async function readPeriod(d: Deployment, series: string, period: number): Promise<PeriodState> {
  const id = d.contracts?.oracle?.id;
  if (!id) throw new Error(`${d.file} has no oracle`);
  const tx = await new OracleClient(options(d, id)).period({ series, period });
  return unwrap(`oracle.period(${series}, ${period})`, tx.result as ResultLike<PeriodState>);
}

/** `oracle.resolve`: the same call a market makes when it settles. */
export async function readResolution(d: Deployment, series: string, period: number, policy: Policy): Promise<Resolution> {
  const id = d.contracts?.oracle?.id;
  if (!id) throw new Error(`${d.file} has no oracle`);
  const tx = await new OracleClient(options(d, id)).resolve({ series, period, policy });
  return unwrap(`oracle.resolve(${series}, ${period}, ${policy.tag})`, tx.result as ResultLike<Resolution>);
}

export async function readMarket(d: Deployment, marketId: number): Promise<Market> {
  const id = d.contracts?.market?.id;
  if (!id) throw new Error(`${d.file} has no market contract`);
  const tx = await new MarketClient(options(d, id)).market({ id: BigInt(marketId) });
  return unwrap(`market.market(${marketId})`, tx.result as ResultLike<Market>);
}

/** `lastprice` on the SEP-40 feed, in its 14 decimals: the call another contract makes for a price. */
export async function readFeed(d: Deployment, name: string): Promise<bigint | undefined> {
  const id = d.contracts?.feed?.id;
  if (!id) throw new Error(`${d.file} has no price feed`);
  const tx = await new FeedClient(options(d, id)).lastprice({ asset: { tag: "Other", values: [name] } });
  return tx.result?.price;
}

/** A note's coupon as its contract computes it now, and what it has paid its holder. */
export async function readNote(d: Deployment, id: string): Promise<{ couponBps: bigint; paid?: bigint }> {
  const note = new NoteClient(options(d, id));
  const [coupon, paid] = await Promise.all([note.coupon_bps(), note.paid()]);
  return { couponBps: unwrap("note.coupon_bps()", coupon.result as ResultLike<bigint>), paid: paid.result ?? undefined };
}

export function chainStatus(v: Vintage, nowSeconds: bigint): Status {
  return effectiveStatus(
    {
      label: v.input.label,
      value: v.input.value,
      releasedAt: v.input.released_at,
      finalizesAt: v.finalizes_at,
      status: v.status.tag,
    },
    nowSeconds,
  );
}

export const hex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
