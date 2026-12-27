/** What the page needs from the network to sell and settle cover. Tests stand in for it. */
import type { Cover, Offer, Terms } from "@first-print/bindings/cover";
import { coverClient } from "@first-print/chain/clients";
import { fund, ledgerTime, nativeSac, read, send } from "@first-print/chain/tx";
import type { Keypair } from "@stellar/stellar-sdk";
import { idOf, netOf, readPeriod } from "./chain";
import type { Deployment } from "./data";

export interface CoverChain {
  oracle: string;
  token: string;
  /** Close time of the latest ledger, in unix seconds. The visitor's clock may be wrong. */
  ledgerTime(): Promise<number>;
  fund(publicKey: string): Promise<void>;
  /** The estimates of a period that nobody can challenge any more, by their labels. */
  finalLabels(series: string, period: number): Promise<string[]>;
  open(writer: Keypair, terms: Terms): Promise<{ id: bigint; tx: string }>;
  /** Returns what the cover cost. */
  buy(buyer: Keypair, id: bigint, amount: bigint): Promise<{ amount: bigint; tx: string }>;
  settle(kp: Keypair, id: bigint): Promise<string>;
  payBuyer(kp: Keypair, id: bigint, buyer: string): Promise<{ amount: bigint; tx: string }>;
  payWriter(kp: Keypair, id: bigint): Promise<{ amount: bigint; tx: string }>;
  offer(id: bigint): Promise<Offer>;
  cover(id: bigint, buyer: string): Promise<Cover>;
  sleep(ms: number): Promise<void>;
}

/** The cover contract of `d`. */
export function coverChain(d: Deployment): CoverChain {
  const contractId = idOf(d, "cover");
  const net = netOf(d);
  const client = (kp?: Keypair) => coverClient(net, contractId, kp);
  const paid = async (label: string, call: ReturnType<ReturnType<typeof client>["pay_writer"]>) => {
    const r = await send(net, label, call);
    return { amount: r.result, tx: r.record.hash };
  };
  return {
    oracle: d.contracts.oracle.id,
    token: nativeSac(net),
    ledgerTime: () => ledgerTime(net),
    fund: async (pk) => {
      await fund(net, pk, { attempts: 4, delayMs: 2_000 });
    },
    finalLabels: async (series, period) =>
      (await readPeriod(d, series, period)).vintages
        .filter((v) => v.status.tag === "Final")
        .map((v) => v.input.label),
    open: async (kp, terms) => {
      const r = await send(net, "open", client(kp).open({ terms }));
      return { id: r.result, tx: r.record.hash };
    },
    buy: (kp, id, amount) => paid("buy", client(kp).buy({ buyer: kp.publicKey(), id, amount })),
    settle: async (kp, id) => (await send(net, "settle", client(kp).settle({ id }))).record.hash,
    payBuyer: (kp, id, buyer) => paid("pay buyer", client(kp).pay_buyer({ id, buyer })),
    payWriter: (kp, id) => paid("pay writer", client(kp).pay_writer({ id })),
    offer: (id) => read<Offer>("offer", client().offer({ id })),
    cover: (id, buyer) => read<Cover>("cover", client().cover({ id, buyer })),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  };
}
