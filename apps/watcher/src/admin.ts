/**
 * What only the oracle's admin can do about a figure: say that it will never
 * come, and rule on a challenge. Both are written into the deployment file. A
 * call can go through although its answer gets lost, so a run that was cut off
 * is just repeated.
 */
import {
  eventTx,
  isVersion,
  oracleClient,
  read,
  send,
  versionName,
  type TxRecord,
  type VersionKey,
} from "@first-print/chain";
import { txLine, type OpsContext } from "./ops";

const sentIn = (tx: TxRecord | undefined) =>
  tx ? txLine(tx) : "a transaction that the network has forgotten";

/**
 * Tells the oracle that an official version will never come. It takes versions
 * in order, so without this the next one couldn't be recorded either. There is
 * no way back: a market on the skipped version refunds, and one on the first
 * print gets the version after it. So settle what still waits for it first.
 */
export async function skipVersion(
  { file, net, keys, log }: OpsContext,
  { series, period, label }: VersionKey,
): Promise<TxRecord | undefined> {
  const v = { series, period, label };
  const { id } = file.contract("oracle");
  const oracle = oracleClient(net, id, keys.keypair("admin"));
  const what = `skip ${versionName(v)}`;
  const { skipped } = await read("period", oracle.period({ series, period }));
  const tx = skipped.includes(label)
    ? await eventTx(net, id, oracle.skippedEventFilter(v), what)
    : (await send(net, what, oracle.skip_label(v))).record;
  const known = (file.data.skipped ??= []);
  if (!known.some(isVersion(v))) {
    known.push({ ...v, ...(tx ? { tx: tx.hash } : {}) });
    if (tx) file.record(tx);
    else file.save();
  }
  log(`${versionName(v)}: skipped in ${sentIn(tx)}`);
  return tx;
}

/** The figures of these periods that somebody has challenged and nobody has ruled on yet. */
export async function disputedFigures(
  { file, net }: OpsContext,
  periods: ReadonlyArray<Pick<VersionKey, "series" | "period">>,
): Promise<VersionKey[]> {
  const oracle = oracleClient(net, file.contract("oracle").id);
  const disputed: VersionKey[] = [];
  for (const { series, period } of periods) {
    const { vintages } = await read("period", oracle.period({ series, period }));
    for (const { status, input } of vintages)
      if (status.tag === "Disputed") disputed.push({ series, period, label: input.label });
  }
  return disputed;
}

/**
 * Rules on a challenge. A figure that is kept is final at once, and the
 * challenger loses the bond. Otherwise the figure is thrown out, the bond goes
 * back, and a corrected figure can be proposed in its place.
 */
export async function ruleOnChallenge(
  { file, net, keys, log }: OpsContext,
  { series, period, label }: VersionKey,
  keep: boolean,
): Promise<TxRecord | undefined> {
  const v = { series, period, label };
  const { id } = file.contract("oracle");
  const oracle = oracleClient(net, id, keys.keypair("admin"));
  const what = `resolve dispute ${versionName(v)}`;
  const { vintages } = await read("period", oracle.period({ series, period }));
  const last = vintages.findLast((x) => x.input.label === label);
  if (!last?.challenger) throw new Error(`${versionName(v)}: nobody has challenged it`);

  const record = file.data.vintages.find((x) => isVersion(v)(x) && x.attempt === last.attempt);
  if (!record) throw new Error(`${versionName(v)} isn't in ${file.path}`);

  const { tag } = last.status;
  let tx: TxRecord | undefined;
  if (tag === "Disputed")
    tx = (await send(net, what, oracle.resolve_dispute({ ...v, keep }))).record;
  else if (tag === (keep ? "Final" : "Voided"))
    tx = await eventTx(net, id, oracle.disputeResolvedEventFilter(v), what);
  else throw new Error(`${versionName(v)}: the ruling was the other one, it is ${tag}`);

  if (!tx && !keep)
    throw new Error(
      `${versionName(v)} was thrown out, but the network has forgotten the transaction, so ${file.path} can't name it`,
    );
  if (tx && !keep) record.voided_tx = tx.hash;
  if (tx && !file.data.txs.some((x) => x.hash === tx.hash)) file.record(tx);
  log(`${versionName(v)}: ${keep ? "kept" : "thrown out"} in ${sentIn(tx)}`);
  return tx;
}
