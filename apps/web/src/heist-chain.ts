/**
 * What the page needs from the network to rob contracts with the published keys. Tests stand in for
 * it. The oracle here is a copy of the live one that anybody can sign for (`pnpm deploy:open`).
 */
import type { VintageInput } from "@first-print/bindings/oracle";
import { aidClient, oracleClient, witnessClient } from "@first-print/chain/clients";
import { read, send, sendRefused } from "@first-print/chain/tx";
import {
  PARIS_REPORTS_ID,
  PUBLISHED_ATTESTORS,
  sha256,
  signMessage,
  utf8,
} from "@first-print/core";
import type { Keypair } from "@stellar/stellar-sdk";
import { aidChain, type AidChain } from "./aid-chain";
import { idOf, netOf } from "./chain";
import { claimToSign } from "./claims";
import { PARIS, type Deployment, type OpenOracle } from "./data";

/** The version that a contract asks for, and that the thief makes up. */
export const LABEL = PARIS.labels[0];

export interface HeistChain
  extends
    Pick<AidChain, "ledgerTime" | "fund" | "open" | "pay" | "outcomes" | "sleep">,
    Pick<OpenOracle, "oracle" | "witness"> {
  /** Test XLM. */
  token: string;
  /** Whether the oracle has no number for this day yet. */
  isFree(day: number): Promise<boolean>;
  /** Signs this temperature with the published keys and puts it on the oracle. */
  lie(kp: Keypair, day: number, tenths: bigint): Promise<string>;
  /** Asks a contract to pay that won't. The failed transaction stays on the ledger. */
  refused(kp: Keypair, id: bigint, day: number): Promise<{ code: string; tx: string }>;
}

/** The contracts that get robbed are aids of `d`, on the same network as the open oracle. */
export function heistChain(d: Deployment, { oracle, witness, threshold }: OpenOracle): HeistChain {
  const net = netOf(d);
  const aid = aidChain(d);
  return {
    ...aid,
    oracle,
    witness,
    token: aid.tokens.XLM,
    isFree: async (period) => {
      const at = { series: PARIS.id, period };
      return (await read("period", oracleClient(net, oracle).period(at))).vintages.length === 0;
    },
    lie: async (kp, period, tenths) => {
      const at = { series: PARIS.id, period };
      const now = await aid.ledgerTime();
      const v: VintageInput = {
        label: LABEL,
        value: tenths,
        released_at: BigInt(now - 60),
        doc_sha256: sha256(utf8(`There is no such report: ${tenths} on ${period}`)),
        anchor: {
          tier: { tag: "AttestedOnly", values: undefined },
          tx_hash: new Uint8Array(32),
          ledger: 0,
          posted_at: 0n,
        },
        extractor: sha256(utf8(PARIS_REPORTS_ID)),
      };
      const message = claimToSign(net, oracle, at, v);
      const sigs = PUBLISHED_ATTESTORS.slice(0, threshold).map((seed, index) => ({
        index,
        sig: signMessage(seed, message),
      }));
      const sent = await send(
        net,
        "propose",
        oracleClient(net, oracle, kp).propose({ ...at, v, sigs }),
      );
      return sent.record.hash;
    },
    refused: async (kp, id, period) => {
      const client = aidClient(net, idOf(d, "aid"), kp);
      const { refused, hash } = await sendRefused(
        net,
        "pay",
        kp,
        client.pay({ id }),
        client.aid({ id }),
        witnessClient(net, witness, kp).resolve({
          series: PARIS.id,
          period,
          policy: { tag: "Label", values: [LABEL] },
        }),
      );
      return { code: refused, tx: hash };
    },
  };
}
