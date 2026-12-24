/** Read-only contract calls (simulation only: no signatures, no fees). open-market.ts is the only code that writes. */
import { Client as MarketClient, type Market } from "@first-print/bindings/market";
import { Client as OracleClient, type PeriodState, type Policy, type Resolution, type Vintage } from "@first-print/bindings/oracle";
import { effectiveStatus, type Status } from "@first-print/core";
import { rpcUrl } from "./config";
import type { Deployment } from "./data";

function options(d: Deployment, contractId: string) {
  const url = rpcUrl(d);
  return { contractId, networkPassphrase: d.network_passphrase, rpcUrl: url, allowHttp: url.startsWith("http://") };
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
