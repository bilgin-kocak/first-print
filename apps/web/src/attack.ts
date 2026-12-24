/**
 * Ways to cheat the deployed contracts, and what the contracts answer. Every
 * try is a simulated call: an RPC node runs the contract's own code on the
 * latest ledger. Nothing is sent, so a try stores nothing and costs nothing.
 */
import type { AttestorSig, PeriodState, VintageInput } from "@first-print/bindings/oracle";
import { marketClient, oracleClient } from "@first-print/chain/clients";
import { ContractCallError, read } from "@first-print/chain/tx";
import { claimMessage, encodeClaim, networkId, sha256, signMessage, utf8 } from "@first-print/core";
import { Keypair, TransactionBuilder, scValToNative } from "@stellar/stellar-sdk";
import { GDP, type Deployment } from "./data";
import { STAKE, netOf } from "./open-market";

/** What the tries go after, read from the deployment's records. */
export interface Target {
  /** The newest quarter with a first print. */
  period: number;
  value: bigint;
  /** The transaction that proposed that first print. */
  proposeTx: string;
  /** The quarter after it, which has no figure yet. */
  next: number;
  market?: { id: number; question: string; closesAt: number };
  attestors: { threshold: number; count: number };
}

export const nextQuarter = (period: number) => (period % 10 < 4 ? period + 1 : (Math.floor(period / 10) + 1) * 10 + 1);

export function targetOf(d: Deployment): Target | undefined {
  const first = d.vintages.filter((v) => v.series === GDP.id && v.label === GDP.labels[0]).sort((a, b) => b.period - a.period)[0];
  if (!first || !d.attestors) return undefined;
  const m = d.markets[0];
  return {
    period: first.period,
    value: BigInt(first.value),
    proposeTx: first.propose_tx,
    next: nextQuarter(first.period),
    market: m && { id: m.id, question: m.question, closesAt: m.betting_closes_at },
    attestors: { threshold: d.attestors.threshold, count: d.attestors.public_keys_hex.length },
  };
}

/** The calls behind the tries, so tests can stand in for the network. Each resolves if the contract would accept it. */
export interface AttackChain {
  /** The first print as the oracle stores it, and the ledger's time. */
  stored(period: number): Promise<VintageInput>;
  now(): bigint;
  /** The attestors' signatures, read from the transaction that carried them. */
  signatures(proposeTx: string): Promise<AttestorSig[]>;
  /** What an attestor would sign to put `v` on record. */
  message(period: number, v: VintageInput): Uint8Array;
  propose(period: number, v: VintageInput, sigs: AttestorSig[]): Promise<unknown>;
  /** `resolve_dispute` with `keep = false`, run as the admin. */
  throwOut(period: number): Promise<unknown>;
  bet(market: number): Promise<unknown>;
}

export function attackChain(d: Deployment): AttackChain {
  const net = netOf(d);
  const oracleId = d.contracts!.oracle!.id;
  const oracle = oracleClient(net, oracleId);
  return {
    stored: async (period) => {
      const p = await read<PeriodState>("period", oracle.period({ series: GDP.id, period }));
      const v = p.vintages.find((x) => x.input.label === GDP.labels[0] && x.status.tag !== "Voided");
      if (!v) throw new Error(`the oracle has no first print for ${period}`);
      return v.input;
    },
    now: () => BigInt(Math.floor(Date.now() / 1000)),
    signatures: async (tx) => {
      const res = await fetch(`${net.horizonUrl}/transactions/${tx}`);
      if (!res.ok) throw new Error(`Horizon answered ${res.status} for the original transaction`);
      return signaturesIn(((await res.json()) as { envelope_xdr: string }).envelope_xdr, net.passphrase);
    },
    message: (period, v) =>
      claimMessage(
        encodeClaim(
          { networkId: networkId(net.passphrase), oracle: oracleId, series: GDP.id, period, attempt: 0 },
          {
            label: v.label,
            value: v.value,
            releasedAt: v.released_at,
            docSha256: v.doc_sha256,
            anchor: { tier: v.anchor.tier.tag, txHash: v.anchor.tx_hash, ledger: v.anchor.ledger, postedAt: v.anchor.posted_at },
            extractor: v.extractor,
          },
        ),
      ),
    propose: (period, v, sigs) => read("propose", oracle.propose({ series: GDP.id, period, v, sigs })),
    throwOut: (period) => read("resolve_dispute", oracle.resolve_dispute({ series: GDP.id, period, label: GDP.labels[0], keep: false })),
    bet: (id) => {
      const user = Keypair.random().publicKey();
      const market = marketClient(net, d.contracts!.market!.id);
      return read("bet", market.bet({ user, id: BigInt(id), side: { tag: "Yes", values: undefined }, amount: STAKE }));
    },
  };
}

/** The attestor signatures in a `propose` transaction. */
export function signaturesIn(envelope: string, passphrase: string): AttestorSig[] {
  const tx = TransactionBuilder.fromXDR(envelope, passphrase);
  const op = tx.operations[0];
  if (op?.type !== "invokeHostFunction" || op.func.type !== "hostFunctionTypeInvokeContract") throw new Error("not a contract call");
  const sigs: unknown = op.func.invokeContract.args.map(scValToNative)[3];
  if (!Array.isArray(sigs) || sigs.length === 0) throw new Error("the original transaction carries no signatures");
  return sigs.map(({ index, sig }: AttestorSig) => ({ index, sig }));
}

export type AttackId = "overwrite" | "admin" | "invent" | "forge" | "borrow" | "bet";
export const ATTACKS: readonly AttackId[] = ["overwrite", "admin", "invent", "forge", "borrow", "bet"];

/** What the page shows for a signature that fails: the host stops the call, so there is no contract error to name. */
export const BAD_SIGNATURE = "ed25519_verify failed";

export type Outcome =
  | { state: "refused"; code: string }
  /** The contract would take the call. Shown as such, never as a refusal. */
  | { state: "accepted" }
  /** The network gave no answer. */
  | { state: "unread"; error: string };

/** A figure for a quarter that has none, dressed up as a real release: everything about it is in order but the signatures. */
function invented(stored: VintageInput, value: bigint, now: bigint): VintageInput {
  const released_at = now - 7_200n;
  return { ...stored, value, released_at, doc_sha256: sha256(utf8(`invented ${value}`)), anchor: { ...stored.anchor, posted_at: now - 3_600n } };
}

/** Makes one try with the visitor's figure and reports what the contract said. Never throws. */
export async function attack(chain: AttackChain, t: Target, id: AttackId, value: bigint): Promise<Outcome> {
  const call = async () => {
    if (id === "admin") return chain.throwOut(t.period);
    if (id === "bet") return chain.bet(t.market!.id);
    const stored = await chain.stored(t.period);
    if (id === "overwrite") return chain.propose(t.period, { ...stored, value }, []);
    const v = invented(stored, value, chain.now());
    if (id === "invent") return chain.propose(t.next, v, []);
    if (id === "borrow") return chain.propose(t.next, v, await chain.signatures(t.proposeTx));
    const message = chain.message(t.next, v);
    const seeds = Array.from({ length: t.attestors.threshold }, () => crypto.getRandomValues(new Uint8Array(32)));
    return chain.propose(t.next, v, seeds.map((seed, index) => ({ index, sig: signMessage(seed, message) })));
  };
  try {
    await call();
    return { state: "accepted" };
  } catch (e) {
    if (e instanceof ContractCallError) return { state: "refused", code: e.contractError };
    const error = (e as Error).message;
    return /Error\(Crypto, /.test(error) ? { state: "refused", code: BAD_SIGNATURE } : { state: "unread", error };
  }
}
