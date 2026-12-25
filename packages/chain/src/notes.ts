/** Issues a GDP-linked note (examples/note) and pays its coupon. */
import type { Terms } from "@first-print/bindings/note";
import type { Policy, Resolution } from "@first-print/bindings/oracle";
import { SERIES } from "@first-print/core";
import { NoteClient, noteClient, oracleClient } from "./clients";
import type { DeploymentFile } from "./deployments";
import type { Keys } from "./keys";
import type { Net } from "./network";
import { policyText, type NoteRecord } from "./records";
import { uploadOnce, type Log } from "./stack";
import { askUntil, clientOptions, deployContract, nativeSac, read, send } from "./tx";

export interface NoteSpec {
  name: string;
  period: number;
  policy: Policy;
  baseBps: bigint;
  capBps: bigint;
  principal: bigint;
  fallbackAt: bigint;
}

/**
 * Deploys a GDP-linked note (once). Its constructor takes the largest coupon from the `issuer`
 * account.
 */
export async function issueNote(opts: {
  net: Net;
  keys: Keys;
  file: DeploymentFile;
  wasm: Uint8Array;
  spec: NoteSpec;
  log: Log;
}): Promise<NoteRecord> {
  const { net, keys, file, spec, log } = opts;
  const notes = (file.data.notes ??= []);
  const known = notes.find((n) => n.name === spec.name);
  if (known) {
    log(`note ${spec.name}: already issued as ${known.id}`);
    return known;
  }
  const issuer = keys.keypair("issuer");
  const wasmHash = await uploadOnce({ net, kp: issuer, file, name: "note", code: opts.wasm, log });
  const terms: Terms = {
    oracle: file.contract("oracle").id,
    period: spec.period,
    policy: spec.policy,
    base_bps: spec.baseBps,
    cap_bps: spec.capBps,
    principal: spec.principal,
    token: file.data.native_sac ?? nativeSac(net),
    issuer: issuer.publicKey(),
    holder: keys.publicKey("holder"),
    fallback_at: spec.fallbackAt,
  };
  const { id, record } = await deployContract(
    net,
    `issue note ${spec.name}`,
    NoteClient.deploy({ terms }, { ...clientOptions(net, issuer), wasmHash, format: "hex" }),
  );
  const note: NoteRecord = {
    name: spec.name,
    id,
    series: SERIES.US_REAL_GDP_SAAR.id,
    period: spec.period,
    policy: policyText(spec.policy),
    base_bps: Number(spec.baseBps),
    cap_bps: Number(spec.capBps),
    principal: spec.principal.toString(),
    fallback_at: Number(spec.fallbackAt),
    issue_tx: record.hash,
  };
  notes.push(note);
  file.record(record);
  log(`note ${spec.name}: issued as ${note.id} in ${record.hash}`);
  return note;
}

/** The figure that `who` pays on. Throws while the oracle has none. */
export function readyAnswer(who: string, r: Resolution): { label: string; value: string } {
  if (r.tag !== "Ready") throw new Error(`${who}: the oracle answers ${r.tag}`);
  return { label: r.values[1], value: r.values[0].toString() };
}

/**
 * Pays a note's coupon (once) and records the oracle's answer behind it. Anyone may send it; here
 * the admin does.
 */
export async function payNote(opts: {
  net: Net;
  keys: Keys;
  file: DeploymentFile;
  note: NoteRecord;
  policy: Policy;
  log: Log;
}): Promise<NonNullable<NoteRecord["pay"]>> {
  const { net, keys, file, note, policy, log } = opts;
  if (note.pay) return note.pay;
  const admin = keys.keypair("admin");
  const oracle = oracleClient(net, file.contract("oracle").id, admin);
  const client = noteClient(net, note.id, admin);
  const answer = readyAnswer(
    note.name,
    await read("resolve", oracle.resolve({ series: note.series, period: note.period, policy })),
  );
  const couponBps = await read("coupon_bps", client.coupon_bps());
  const { record } = await send(net, `pay note ${note.name}`, client.pay());
  const payout = await askUntil(
    () => read("payout", client.payout()),
    (p) => p !== undefined,
  );
  if (payout?.holder_held !== 0n)
    throw new Error(`note ${note.name}: the holder didn't get the coupon in ${record.hash}`);
  note.pay = {
    answer,
    coupon_bps: Number(couponBps),
    amount: payout.coupon.toString(),
    tx: record.hash,
  };
  file.record(record);
  log(`note ${note.name}: paid ${payout.coupon} stroops in ${record.hash}`);
  return note.pay;
}
