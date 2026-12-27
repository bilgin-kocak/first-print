/** Offers, sells and settles cover against a revision (examples/cover). */
import type { Terms } from "@first-print/bindings/cover";
import type { Policy } from "@first-print/bindings/oracle";
import { CoverClient, coverClient } from "./clients";
import type { DeploymentFile } from "./deployments";
import type { Keys } from "./keys";
import type { Net } from "./network";
import { policyText, type CoverRecord } from "./records";
import { uploadOnce, type Log } from "./stack";
import { clientOptions, deployContract, nativeSac, send, type TxRecord } from "./tx";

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
  const { record, result } = await send(
    net,
    `open cover ${spec.name}`,
    coverClient(net, file.contract("cover").id, writer).open({ terms }),
  );
  const cover: CoverRecord = {
    name: spec.name,
    id: Number(result),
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
    price_bps: Number(spec.priceBps),
    sales_close_at: Number(spec.salesCloseAt),
    fallback_at: Number(spec.fallbackAt),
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
  const { net, keys, file, cover, role, amount, log } = opts;
  const known = cover.bought.find((b) => b.role === role);
  if (known) return known;
  const buyer = keys.keypair(role);
  const { record, result } = await send(
    net,
    `buy cover ${cover.name}`,
    coverClient(net, file.contract("cover").id, buyer).buy({
      buyer: buyer.publicKey(),
      id: BigInt(cover.id),
      amount,
    }),
  );
  const bought = {
    role,
    amount: amount.toString(),
    premium: result.toString(),
    tx: record.hash,
  };
  cover.bought.push(bought);
  file.record(record);
  log(`cover ${cover.name}: ${role} pays ${result} for ${amount} stroops in ${record.hash}`);
  return bought;
}

/**
 * Settles an offer (once) and pays our accounts and the writer what it owes them. Goes on where an
 * earlier run stopped.
 */
export async function settleCover(opts: Context & { cover: CoverRecord }): Promise<CoverRecord> {
  const { net, keys, file, cover, log } = opts;
  const client = coverClient(net, file.contract("cover").id, keys.keypair("admin"));
  const id = BigInt(cover.id);
  if (!cover.settle) {
    const { record, result } = await send(net, `settle cover ${cover.name}`, client.settle({ id }));
    cover.settle = { outcome: result.tag, tx: record.hash };
    file.record(record);
    log(`cover ${cover.name}: ${result.tag} in ${record.hash}`);
  }
  const pay = async (role: string, call: () => Promise<{ record: TxRecord; result: bigint }>) => {
    if (cover.paid.some((p) => p.role === role)) return;
    const { record, result } = await call();
    cover.paid.push({ role, amount: result.toString(), tx: record.hash });
    file.record(record);
    log(`cover ${cover.name}: ${role} gets ${result} stroops in ${record.hash}`);
  };
  // When the answer stood, a buyer gets nothing, and the contract refuses to pay it.
  if (cover.settle.outcome !== "Stood")
    for (const { role } of cover.bought)
      await pay(role, () =>
        send(net, `pay buyer ${cover.name}`, client.pay_buyer({ id, buyer: keys.publicKey(role) })),
      );
  await pay(cover.writer, () => send(net, `pay writer ${cover.name}`, client.pay_writer({ id })));
  return cover;
}
