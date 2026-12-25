/**
 * Ways to cheat the deployed contracts, and what the contracts answer. A try is
 * a simulated call: an RPC node runs the contract's own code on the latest
 * ledger, so it stores nothing and costs nothing. The visitor can then send the
 * refused call for real, which leaves a failed transaction on the ledger.
 */
import type { AttestorSig, PeriodState, VintageInput } from "@first-print/bindings/oracle";
import { marketClient, oracleClient } from "@first-print/chain/clients";
import {
  ContractCallError,
  TransactionFailedError,
  fund,
  ledgerTime,
  read,
  sendRefused,
} from "@first-print/chain/tx";
import {
  claimMessage,
  encodeClaim,
  networkId,
  nextPeriod,
  sha256,
  signMessage,
  utf8,
} from "@first-print/core";
import { Keypair, TransactionBuilder, scValToNative, type contract } from "@stellar/stellar-sdk";
import { idOf, netOf } from "./chain";
import { GDP, type Deployment } from "./data";
import { getJson } from "./horizon";
import { STAKE } from "./open-market";
import { trouble } from "./trouble";

/** What the tries go after, read from the deployment's records. */
export interface Target {
  /** The newest quarter with a first print. */
  period: number;
  value: bigint;
  /** The transaction that proposed that first print. */
  proposeTx: string;
  /** The quarter after it, which has no figure on the oracle yet. */
  next: number;
  market?: { id: number; question: string; closesAt: number };
  attestors: { threshold: number; count: number };
}

export function targetOf(d: Deployment): Target | undefined {
  const first = d.vintages
    .filter((v) => v.series === GDP.id && v.label === GDP.labels[0] && !v.voided_tx)
    .sort((a, b) => b.period - a.period)[0];
  const next = first && nextPeriod(first.period);
  if (!next || !d.attestors) return undefined;
  const m = d.markets[0];
  return {
    period: first.period,
    value: BigInt(first.value),
    proposeTx: first.propose_tx,
    next,
    market: m && { id: m.id, question: m.question, closesAt: m.betting_closes_at },
    attestors: { threshold: d.attestors.threshold, count: d.attestors.public_keys_hex.length },
  };
}

/** Why a contract said no, and the failed transaction if the call was sent. */
interface Refusal {
  code: string;
  tx?: string;
}

/**
 * The calls behind the tries, so tests can stand in for the network. Each resolves to nothing if
 * the contract would accept it, which only a simulated call can show: one that would go through is
 * never sent.
 */
export interface AttackChain {
  /** The first print as the oracle stores it. */
  stored(period: number): Promise<VintageInput>;
  /** Close time of the latest ledger, in unix seconds. The visitor's clock may be wrong. */
  now(): Promise<bigint>;
  /** The attestors' signatures, read from the transaction that carried them. */
  signatures(proposeTx: string): Promise<AttestorSig[]>;
  /** What an attestor would sign to put `v` on record. */
  message(period: number, v: VintageInput): Uint8Array;
  propose(period: number, v: VintageInput, sigs: AttestorSig[]): Promise<Refusal | undefined>;
  /** `resolve_dispute` with `keep = false`, run as the admin. */
  throwOut(period: number): Promise<Refusal | undefined>;
  bet(market: number): Promise<Refusal | undefined>;
}

/**
 * What the page shows for a signature that fails: the host stops the call, so there is no contract
 * error to name.
 */
export const BAD_SIGNATURE = "ed25519_verify failed";
const badSignature = (text: string) => /Error\(Crypto, /.test(text);

/**
 * Asks the contracts of `d`. With a `sender`, a call that they refuse is also sent, from that
 * account.
 */
export function attackChain(d: Deployment, sender?: Keypair): AttackChain {
  const net = netOf(d);
  const oracleId = d.contracts.oracle.id;
  const oracle = oracleClient(net, oracleId, sender);
  type Call = Promise<contract.AssembledTransaction<unknown>>;
  /** `like` reads the same entries as `call`. */
  async function answer(what: string, call: Call, like: () => Call): Promise<Refusal | undefined> {
    if (sender) {
      const { refused, hash } = await sendRefused(net, what, sender, call, like());
      return { code: badSignature(refused) ? BAD_SIGNATURE : refused, tx: hash };
    }
    try {
      await read(what, call);
      return undefined;
    } catch (e) {
      if (e instanceof ContractCallError) return { code: e.contractError };
      if (badSignature((e as Error).message)) return { code: BAD_SIGNATURE };
      throw e;
    }
  }
  return {
    stored: async (period) => {
      const p = await read<PeriodState>("period", oracle.period({ series: GDP.id, period }));
      const v = p.vintages.find(
        (x) => x.input.label === GDP.labels[0] && x.status.tag !== "Voided",
      );
      if (!v) throw new Error(`the oracle has no first print for ${period}`);
      return v.input;
    },
    now: async () => BigInt(await ledgerTime(net)),
    signatures: async (tx) => {
      const { envelope_xdr } = await getJson<{ envelope_xdr: string }>(
        `${net.horizonUrl}/transactions/${tx}`,
      );
      return signaturesIn(envelope_xdr, net.passphrase);
    },
    message: (period, v) =>
      claimMessage(
        encodeClaim(
          {
            networkId: networkId(net.passphrase),
            oracle: oracleId,
            series: GDP.id,
            period,
            attempt: 0,
          },
          {
            label: v.label,
            value: v.value,
            releasedAt: v.released_at,
            docSha256: v.doc_sha256,
            anchor: {
              tier: v.anchor.tier.tag,
              txHash: v.anchor.tx_hash,
              ledger: v.anchor.ledger,
              postedAt: v.anchor.posted_at,
            },
            extractor: v.extractor,
          },
        ),
      ),
    propose: (period, v, sigs) => {
      const at = { series: GDP.id, period };
      return answer("propose", oracle.propose({ ...at, v, sigs }), () => oracle.period(at));
    },
    throwOut: (period) => {
      const at = { series: GDP.id, period };
      return answer(
        "resolve_dispute",
        oracle.resolve_dispute({ ...at, label: GDP.labels[0], keep: false }),
        () => oracle.period(at),
      );
    },
    bet: (id) => {
      const user = (sender ?? Keypair.random()).publicKey();
      const market = marketClient(net, idOf(d, "market"), sender);
      const bet = {
        user,
        id: BigInt(id),
        side: { tag: "Yes" as const, values: undefined },
        amount: STAKE,
      };
      return answer("bet", market.bet(bet), () => market.market({ id: bet.id }));
    },
  };
}

/** The attestor signatures in a `propose` transaction. */
export function signaturesIn(envelope: string, passphrase: string): AttestorSig[] {
  const tx = TransactionBuilder.fromXDR(envelope, passphrase);
  const op = tx.operations[0];
  if (op?.type !== "invokeHostFunction" || op.func.type !== "hostFunctionTypeInvokeContract")
    throw new Error("not a contract call");
  const sigs: unknown = op.func.invokeContract.args.map(scValToNative)[3];
  if (!Array.isArray(sigs) || sigs.length === 0)
    throw new Error("the original transaction carries no signatures");
  return sigs.map(({ index, sig }: AttestorSig) => ({ index, sig }));
}

export type AttackId = "overwrite" | "admin" | "invent" | "forge" | "borrow" | "bet";
export const ATTACKS: readonly AttackId[] = [
  "overwrite",
  "admin",
  "invent",
  "forge",
  "borrow",
  "bet",
];

/** What became of a try. */
export type Reply =
  | ({ state: "refused" } & Refusal)
  /** The contract would take the call. Shown as such, never as a refusal. */
  | { state: "accepted" }
  /**
   * The contract gave no answer; `error` says why, in words. `tx` was sent, but nobody has seen
   * what became of it.
   */
  | { state: "unread"; error: string; tx?: string };

/**
 * A figure for a quarter that has none, dressed up as a real release: everything about it is in
 * order but the signatures.
 */
function invented(stored: VintageInput, value: bigint, now: bigint): VintageInput {
  const released_at = now - 7_200n;
  return {
    ...stored,
    value,
    released_at,
    doc_sha256: sha256(utf8(`invented ${value}`)),
    anchor: { ...stored.anchor, posted_at: now - 3_600n },
  };
}

/** Makes one try with the visitor's figure and reports what the contract said. Never throws. */
export async function attack(
  chain: AttackChain,
  t: Target,
  id: AttackId,
  value: bigint,
): Promise<Reply> {
  const call = async () => {
    if (id === "admin") return chain.throwOut(t.period);
    if (id === "bet") {
      if (!t.market) throw new Error("this deployment has no market to bet on");
      return chain.bet(t.market.id);
    }
    const stored = await chain.stored(t.period);
    if (id === "overwrite") return chain.propose(t.period, { ...stored, value }, []);
    const v = invented(stored, value, await chain.now());
    if (id === "invent") return chain.propose(t.next, v, []);
    if (id === "borrow") return chain.propose(t.next, v, await chain.signatures(t.proposeTx));
    const message = chain.message(t.next, v);
    const seeds = Array.from({ length: t.attestors.threshold }, () =>
      crypto.getRandomValues(new Uint8Array(32)),
    );
    return chain.propose(
      t.next,
      v,
      seeds.map((seed, index) => ({ index, sig: signMessage(seed, message) })),
    );
  };
  try {
    const refusal = await call();
    return refusal ? { state: "refused", ...refusal } : { state: "accepted" };
  } catch (e) {
    return {
      state: "unread",
      error: trouble(e),
      tx: e instanceof TransactionFailedError ? e.hash : undefined,
    };
  }
}

/**
 * Makes one try for real, from an account made for it. The network runs the call, the contract
 * refuses it and the failed transaction stays.
 */
export async function attackForReal(
  d: Deployment,
  t: Target,
  id: AttackId,
  value: bigint,
): Promise<Reply> {
  const sender = Keypair.random();
  try {
    await fund(netOf(d), sender.publicKey(), { attempts: 4, delayMs: 2_000 });
  } catch (e) {
    return { state: "unread", error: trouble(e) };
  }
  return attack(attackChain(d, sender), t, id, value);
}
