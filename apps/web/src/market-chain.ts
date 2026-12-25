/** What the page needs from the network to play in a market: the contract, friendbot and the time. */
import type { Market, Position, Side, Terms } from "@first-print/bindings/market";
import { marketClient } from "@first-print/chain/clients";
import { fund, ledgerTime, nativeSac, read, send } from "@first-print/chain/tx";
import type { Keypair } from "@stellar/stellar-sdk";
import { idOf, netOf } from "./chain";
import type { Deployment } from "./data";

/** An interface, so that tests can stand in for it. */
export interface MarketChain {
  oracle: string;
  token: string;
  /** Close time of the latest ledger, in unix seconds. The visitor's clock may be wrong. */
  ledgerTime(): Promise<number>;
  fund(publicKey: string): Promise<void>;
  create(kp: Keypair, terms: Terms): Promise<{ id: bigint; tx: string }>;
  bet(kp: Keypair, id: bigint, side: Side, amount: bigint): Promise<string>;
  settle(kp: Keypair, id: bigint): Promise<string>;
  claim(kp: Keypair, id: bigint): Promise<{ amount: bigint; tx: string }>;
  market(id: bigint): Promise<Market>;
  /** What an account has staked on each side, and whether it has been paid. */
  position(id: bigint, publicKey: string): Promise<Position>;
  sleep(ms: number): Promise<void>;
}

/** The market contract of `d`. */
export function marketChain(d: Deployment): MarketChain {
  const contractId = idOf(d, "market");
  const net = netOf(d);
  const client = (kp?: Keypair) => marketClient(net, contractId, kp);
  return {
    oracle: d.contracts.oracle.id,
    token: nativeSac(net),
    ledgerTime: () => ledgerTime(net),
    fund: async (pk) => {
      await fund(net, pk, { attempts: 4, delayMs: 2_000 });
    },
    create: async (kp, terms) => {
      const r = await send(net, "create", client(kp).create({ creator: kp.publicKey(), terms }));
      return { id: r.result, tx: r.record.hash };
    },
    bet: async (kp, id, side, amount) =>
      (await send(net, "bet", client(kp).bet({ user: kp.publicKey(), id, side, amount }))).record
        .hash,
    settle: async (kp, id) => (await send(net, "settle", client(kp).settle({ id }))).record.hash,
    claim: async (kp, id) => {
      const r = await send(net, "claim", client(kp).claim({ user: kp.publicKey(), id }));
      return { amount: r.result, tx: r.record.hash };
    },
    market: (id) => read<Market>("market", client().market({ id })),
    position: (id, user) => read<Position>("position", client().position({ id, user })),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  };
}
