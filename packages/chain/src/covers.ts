/**
 * Offers, sells and settles cover against a revision (examples/cover), never twice: a transaction
 * can go through although its answer gets lost, so whatever the file doesn't have is looked up on
 * chain first.
 */
import type { Offer, Terms } from "@first-print/bindings/cover";
import type { Policy } from "@first-print/bindings/oracle";
import { CoverClient, coverClient } from "./clients";
import type { DeploymentFile } from "./deployments";
import { eventTx } from "./events";
import type { Keys } from "./keys";
import type { Net } from "./network";
import { policyText, type CoverRecord } from "./records";
import { uploadOnce, type Log } from "./stack";
import {
  ContractCallError,
  clientOptions,
  deployContract,
  nativeSac,
  read,
  send,
  type TxRecord,
} from "./tx";

export interface CoverSpec {
  name: string;
  /** The question whose answer is covered. */
  question: string;
  series: string;
  period: number;
  cmp: "Gt" | "Gte";
  threshold: bigint;
  scale: number;
  paidOn: Policy;
  later: readonly Policy[];
  /** Account role. */
  writer: string;
  limit: bigint;
  priceBps: bigint;
  salesCloseAt: bigint;
  fallbackAt: bigint;
}

interface Context {
  net: Net;
  keys: Keys;
  file: DeploymentFile;
  log: Log;
}

/** Deploys the cover contract unless the file has one. It holds any number of offers. */
export async function deployCover(opts: Context & { wasm: Uint8Array }): Promise<string> {
  const { net, keys, file, log } = opts;
  const contracts = file.require("contracts");
  if (!contracts.cover) {
    const admin = keys.keypair("admin");
    const upload = { net, kp: admin, file, name: "cover", code: opts.wasm, log };
    const wasmHash = await uploadOnce(upload);
    const { id, record } = await deployContract(
      net,
      "deploy cover",
      CoverClient.deploy({ ...clientOptions(net, admin), wasmHash, format: "hex" }),
    );
    contracts.cover = { id, deploy_tx: record.hash };
    file.record(record);
    log(`cover contract ${id}: deployed in ${record.hash}`);
  }
  return contracts.cover.id;
}

/** The transaction of an earlier run whose answer got lost, by the event it left. */
const sentEarlier = ({ net, file }: Context, topics: string[], label: string) =>
  eventTx(net, file.contract("cover").id, topics, label);

const sentIn = (record: TxRecord | undefined) => (record ? `in ${record.hash}` : "earlier");

/** Saves the file with what just changed in it, and the transaction if we know which one it was. */
const keep = (file: DeploymentFile, record: TxRecord | undefined) =>
  record ? file.record(record) : file.save();

/** An offer that an earlier run of ours made on this question without hearing back. */
async function findOffer(
  client: CoverClient,
  known: readonly CoverRecord[],
  terms: Terms,
): Promise<{ id: bigint; terms: Terms } | undefined> {
  for (let id = BigInt(1 + Math.max(-1, ...known.map((c) => c.id))); ; id++) {
    let offer: Offer;
    try {
      offer = await read("offer", client.offer({ id }));
    } catch (e) {
      if (e instanceof ContractCallError && e.contractError === "OfferUnknown") return undefined;
      throw e;
    }
    const same = (["writer", "series", "period", "threshold", "limit"] as const).every(
      (k) => offer.terms[k] === terms[k],
    );
    if (same) return { id, terms: offer.terms };
  }
}

/** Offers cover on one question (once). The writer pays in the limit. */
export async function openCover(opts: Context & { spec: CoverSpec }): Promise<CoverRecord> {
  const { net, keys, file, spec, log } = opts;
  const covers = (file.data.covers ??= []);
  const known = covers.find((c) => c.name === spec.name);
  if (known) {
    log(`cover ${spec.name}: already on offer as #${known.id}`);
    return known;
  }
  const writer = keys.keypair(spec.writer);
  const terms: Terms = {
    oracle: file.contract("oracle").id,
    series: spec.series,
    period: spec.period,
    cmp: { tag: spec.cmp, values: undefined },
    threshold: spec.threshold,
    scale: spec.scale,
    paid_on: spec.paidOn,
    later: [...spec.later],
    writer: writer.publicKey(),
    token: file.data.native_sac ?? nativeSac(net),
    limit: spec.limit,
    price_bps: spec.priceBps,
    sales_close_at: spec.salesCloseAt,
    fallback_at: spec.fallbackAt,
  };
  const client = coverClient(net, file.contract("cover").id, writer);
  const label = `open cover ${spec.name}`;
  let offer = await findOffer(client, covers, terms);
  let record: TxRecord | undefined;
  if (offer) record = await sentEarlier(opts, client.openedEventFilter({ id: offer.id }), label);
  else {
    const sent = await send(net, label, client.open({ terms }));
    record = sent.record;
    offer = { id: sent.result, terms };
  }
  if (!record)
    throw new Error(
      `${label}: it's on chain already, but the network has forgotten the transaction`,
    );
  const cover: CoverRecord = {
    name: spec.name,
    id: Number(offer.id),
    question: spec.question,
    series: spec.series,
    period: spec.period,
    cmp: spec.cmp,
    threshold: spec.threshold.toString(),
    scale: spec.scale,
    paid_on: policyText(spec.paidOn),
    later: spec.later.map(policyText),
    writer: spec.writer,
    limit: spec.limit.toString(),
    price_bps: Number(offer.terms.price_bps),
    sales_close_at: Number(offer.terms.sales_close_at),
    fallback_at: Number(offer.terms.fallback_at),
    open_tx: record.hash,
    bought: [],
    paid: [],
  };
  covers.push(cover);
  file.record(record);
  log(`cover ${spec.name}: on offer as #${cover.id} in ${record.hash}`);
  return cover;
}

/** Buys cover for one of our accounts, once per account. */
export async function buyCover(
  opts: Context & { cover: CoverRecord; role: string; amount: bigint },
): Promise<CoverRecord["bought"][number]> {
  const { net, keys, file, cover, role, log } = opts;
  const known = cover.bought.find((b) => b.role === role);
  if (known) return known;
  const buyer = keys.keypair(role);
  const client = coverClient(net, file.contract("cover").id, buyer);
  const id = BigInt(cover.id);
  const label = `buy cover ${cover.name}`;
  let { amount, premium } = await read("cover", client.cover({ id, buyer: buyer.publicKey() }));
  let record: TxRecord | undefined;
  if (amount > 0n) record = await sentEarlier(opts, client.boughtEventFilter({ id }), label);
  else {
    amount = opts.amount;
    const call = client.buy({ buyer: buyer.publicKey(), id, amount });
    ({ record, result: premium } = await send(net, label, call));
  }
  const bought = {
    role,
    amount: amount.toString(),
    premium: premium.toString(),
    tx: record?.hash,
  };
  cover.bought.push(bought);
  keep(file, record);
  log(`cover ${cover.name}: ${role} pays ${premium} for ${amount} stroops ${sentIn(record)}`);
  return bought;
}

/**
 * Settles an offer (once) and pays our accounts and the writer what it owes them. Goes on where an
 * earlier run stopped, also when somebody else has made one of the calls since.
 */
export async function settleCover(opts: Context & { cover: CoverRecord }): Promise<CoverRecord> {
  const { net, keys, file, cover, log } = opts;
  const client = coverClient(net, file.contract("cover").id, keys.keypair("admin"));
  const id = BigInt(cover.id);
  if (!cover.settle) {
    const label = `settle cover ${cover.name}`;
    let { outcome } = await read("offer", client.offer({ id }));
    let record: TxRecord | undefined;
    if (outcome.tag !== "Open")
      record = await sentEarlier(opts, client.settledEventFilter({ id }), label);
    else ({ record, result: outcome } = await send(net, label, client.settle({ id })));
    // Nobody can buy from a settled offer, so these stay as they are now.
    const { sold, premiums } = await read("offer", client.offer({ id }));
    cover.settle = {
      outcome: outcome.tag,
      sold: sold.toString(),
      premiums: premiums.toString(),
      tx: record?.hash,
    };
    keep(file, record);
    log(`cover ${cover.name}: ${outcome.tag} ${sentIn(record)}`);
  }
  const { outcome } = cover.settle;
  const pay = async (
    role: string,
    /** What was paid already, if it was. */
    earlier: () => Promise<bigint | undefined>,
    call: () => Promise<{ record: TxRecord; result: bigint }>,
  ) => {
    if (cover.paid.some((p) => p.role === role)) return;
    const paid = await earlier();
    const { record, result } =
      paid === undefined ? await call() : { record: undefined, result: paid };
    cover.paid.push({ role, amount: result.toString(), tx: record?.hash });
    keep(file, record);
    log(`cover ${cover.name}: ${role} gets ${result} stroops ${sentIn(record)}`);
  };
  // When the answer stood, a buyer gets nothing, and the contract refuses to pay it.
  if (outcome !== "Stood")
    for (const { role } of cover.bought) {
      const who = { id, buyer: keys.publicKey(role) };
      await pay(
        role,
        async () => {
          const held = await read("cover", client.cover(who));
          if (held.paid) return outcome === "Changed" ? held.amount : held.premium;
        },
        () => send(net, `pay buyer ${cover.name}`, client.pay_buyer(who)),
      );
    }
  await pay(
    cover.writer,
    async () => {
      const { writer_paid, terms, sold, premiums } = await read("offer", client.offer({ id }));
      if (!writer_paid) return undefined;
      if (outcome === "Refund") return terms.limit;
      return terms.limit + premiums - (outcome === "Changed" ? sold : 0n);
    },
    () => send(net, `pay writer ${cover.name}`, client.pay_writer({ id })),
  );
  return cover;
}

/**
 * Settles each of these offers whose answers are in. One that fails doesn't hold up the others, and
 * one that still waits for a figure isn't a failure.
 */
export async function settleCovers(ctx: Context, covers: readonly CoverRecord[]): Promise<void> {
  const failed: Error[] = [];
  for (const cover of covers) {
    await settleCover({ ...ctx, cover }).catch((cause: Error) => {
      if (cause instanceof ContractCallError && cause.contractError === "NotFinalYet")
        ctx.log(`cover ${cover.name}: not ready to settle yet (NotFinalYet)`);
      else failed.push(new Error(`cover ${cover.name}: ${cause.message}`, { cause }));
    });
  }
  if (failed.length) throw new AggregateError(failed, failed.map((e) => e.message).join("; "));
}
