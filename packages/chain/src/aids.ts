/**
 * Opens aid in parts and pays it out (examples/aid), never twice: a transaction can go through
 * although its answer gets lost, so whatever the file doesn't have is looked up on chain first.
 */
import type { Aid, Outcome, Terms } from "@first-print/bindings/aid";
import type { Policy } from "@first-print/bindings/oracle";
import { AidClient, aidClient } from "./clients";
import { eventTx } from "./events";
import { deployOnce, openOnce, type Context, type DeployOptions } from "./once";
import { policyText, type AidRecord } from "./records";
import { nativeSac, read, send, type TxRecord } from "./tx";

export interface AidSpec {
  name: string;
  /** The contract that it asks for the figures: the file's oracle, or a witness beside it. */
  source?: string;
  series: string;
  period: number;
  /** `Lte` for a storm's pressure: the lower, the stronger. */
  cmp: "Gte" | "Lte";
  scale: number;
  /** The versions that count for each part, the line to reach, and what each person gets. */
  parts: ReadonlyArray<{ on: readonly Policy[]; threshold: bigint; amount: bigint }>;
  /** Account roles. */
  fund: string;
  people: readonly string[];
  fallbackAt: bigint;
}

/** Deploys the aid contract unless the file has one. It holds aid for any number of events. */
export async function deployAid(opts: Context & { wasm: Uint8Array }): Promise<string> {
  const kp = opts.keys.keypair("admin");
  const deploy = (options: DeployOptions) => AidClient.deploy(options);
  return (await deployOnce({ ...opts, kp, name: "aid", deploy, also: {} })).id;
}

/** Whether the contract's aid is ours: on the same figures, from the same fund to the same people. */
const isSame = (terms: Terms) => (aid: Aid) =>
  (["fund", "oracle", "series", "period"] as const).every((k) => aid.terms[k] === terms[k]) &&
  aid.terms.people.join() === terms.people.join();

/** Opens aid (once). The fund pays in every part for everyone on the list. */
export async function openAid(opts: Context & { spec: AidSpec }): Promise<AidRecord> {
  const { net, keys, file, spec, log } = opts;
  const aids = (file.data.aids ??= []);
  const known = aids.find((a) => a.name === spec.name);
  if (known) {
    log(`aid ${spec.name}: already open as #${known.id}`);
    return known;
  }
  const fund = keys.keypair(spec.fund);
  const contractId = file.contract("aid").id;
  const terms: Terms = {
    oracle: spec.source ?? file.contract("oracle").id,
    series: spec.series,
    period: spec.period,
    cmp: { tag: spec.cmp, values: undefined },
    scale: spec.scale,
    parts: spec.parts.map((p) => ({ ...p, on: [...p.on] })),
    people: spec.people.map((role) => keys.publicKey(role)),
    fund: fund.publicKey(),
    token: file.data.native_sac ?? nativeSac(net),
    fallback_at: spec.fallbackAt,
  };
  const client = aidClient(net, contractId, fund);
  const label = `open aid ${spec.name}`;
  const { id, record, earlier } = await openOnce({
    net,
    contractId,
    label,
    known: aids,
    ask: (id) => read("aid", client.aid({ id })),
    unknown: "AidUnknown",
    isOurs: isSame(terms),
    event: (id) => client.openedEventFilter({ id }),
    open: () => send(net, label, client.open({ terms })),
  });
  const { parts, fallback_at } = earlier?.terms ?? terms;
  const opened: AidRecord = {
    name: spec.name,
    id: Number(id),
    source: spec.source,
    series: spec.series,
    period: spec.period,
    cmp: spec.cmp,
    scale: spec.scale,
    parts: parts.map((p) => ({
      on: p.on.map(policyText),
      threshold: p.threshold.toString(),
      amount: p.amount.toString(),
    })),
    fund: spec.fund,
    people: [...spec.people],
    fallback_at: Number(fallback_at),
    open_tx: record.hash,
  };
  aids.push(opened);
  file.record(record);
  log(`aid ${spec.name}: open as #${opened.id} in ${record.hash}`);
  return opened;
}

/**
 * Pays what the official figures decide by now. Goes on where an earlier run stopped, also when
 * somebody else has made the call since. Without a new final figure the contract refuses
 * (NotFinalYet).
 */
export async function payAid(opts: Context & { aid: AidRecord }): Promise<AidRecord> {
  const { net, keys, file, aid, log } = opts;
  const contractId = file.contract("aid").id;
  const client = aidClient(net, contractId, keys.keypair("admin"));
  const id = BigInt(aid.id);
  const label = `pay aid ${aid.name}`;
  /** Writes down which parts are decided now. `paidIn` finds the transaction of one. */
  const keep = async (
    outcomes: readonly Outcome[],
    paidIn: (part: number) => Promise<TxRecord | undefined>,
  ) => {
    for (const [i, { tag }] of outcomes.entries()) {
      const part = aid.parts[i]!;
      if (tag === "Waiting" || part.decided) continue;
      const record = await paidIn(i);
      part.decided = { outcome: tag, tx: record?.hash };
      if (record && !file.data.txs.some((t) => t.hash === record.hash)) file.record(record);
      else file.save();
      log(`aid ${aid.name}: part ${i + 1} ${tag} ${record ? `in ${record.hash}` : "earlier"}`);
    }
  };
  const { outcomes } = await read("aid", client.aid({ id }));
  await keep(outcomes, (part) =>
    eventTx(net, contractId, client.decidedEventFilter({ id, part }), label),
  );
  if (outcomes.some((o) => o.tag === "Waiting")) {
    const { record, result } = await send(net, label, client.pay({ id }));
    await keep(result, () => Promise.resolve(record));
  }
  return aid;
}
