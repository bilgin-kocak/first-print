/** Reads from the contracts: simulated calls, without signatures or fees. Only open-market.ts and attack.ts send transactions. */
import type { Market } from "@first-print/bindings/market";
import type { PeriodState, Policy, Resolution, Vintage } from "@first-print/bindings/oracle";
import { feedClient, marketClient, noteClient, oracleClient } from "@first-print/chain/clients";
import { writeNetwork, type Net } from "@first-print/chain/network";
import { read } from "@first-print/chain/tx";
import { effectiveStatus, type Status } from "@first-print/core";
import { rpcUrl } from "./config";
import type { Deployment } from "./data";

/** The network of `d`. Refuses any but testnet and local. */
export function netOf(d: Deployment): Net {
  const net: Net = { ...writeNetwork({ WRITE_NETWORK: d.network }), rpcUrl: rpcUrl(d) };
  if (net.passphrase !== d.network_passphrase) throw new Error(`${d.file} is not on ${net.name}`);
  return net;
}

/** The address of a contract, which `d` has to have. */
export function idOf(d: Deployment, contract: keyof Deployment["contracts"]): string {
  const id = d.contracts[contract]?.id;
  if (!id) throw new Error(`${d.file} has no ${contract} contract`);
  return id;
}

export const readPeriod = async (d: Deployment, series: string, period: number) =>
  read<PeriodState>("oracle.period", oracleClient(netOf(d), d.contracts.oracle.id).period({ series, period }));

/** The same call a market makes when it settles. */
export const readResolution = async (d: Deployment, series: string, period: number, policy: Policy) =>
  read<Resolution>("oracle.resolve", oracleClient(netOf(d), d.contracts.oracle.id).resolve({ series, period, policy }));

export const readMarket = async (d: Deployment, id: number) => read<Market>("market.market", marketClient(netOf(d), idOf(d, "market")).market({ id: BigInt(id) }));

/** The call another contract makes for a price, in the feed's 14 decimals. */
export const readFeed = async (d: Deployment, name: string) =>
  (await read("feed.lastprice", feedClient(netOf(d), idOf(d, "feed")).lastprice({ asset: { tag: "Other", values: [name] } })))?.price;

/** A note's coupon in basis points, as its own contract works it out. */
export const readCoupon = async (d: Deployment, id: string) => Number(await read<bigint>("note.coupon_bps", noteClient(netOf(d), id).coupon_bps()));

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
