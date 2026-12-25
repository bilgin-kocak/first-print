/**
 * propose: submit an attested vintage to the oracle (SPEC §6.2). Idempotent:
 * a label that already holds the same document is reported, not resubmitted.
 */
import { bytesToHex, networkId, type VintageInput } from "@first-print/core";
import {
  ATTESTOR_THRESHOLD,
  oracleClient,
  read,
  send,
  type Net,
  type TxRecord,
} from "@first-print/chain";
import type { Keypair } from "@stellar/stellar-sdk";
import { attest, toContractInput } from "./attest";
import { RefusedError } from "./pipeline";

export type ProposeOutcome =
  | { status: "proposed"; attempt: number; record: TxRecord }
  | { status: "already-proposed"; attempt: number };

export async function proposeVintage(opts: {
  net: Net;
  oracleId: string;
  submitter: Keypair;
  attestorSeeds: readonly Uint8Array[];
  series: string;
  period: number;
  vintage: VintageInput;
  log?: (msg: string) => void;
}): Promise<ProposeOutcome> {
  const { net, oracleId, series, period, vintage: v } = opts;
  const log = opts.log ?? (() => {});
  const oracle = oracleClient(net, oracleId, opts.submitter);
  const state = await read("period", oracle.period({ series, period }));
  const docHex = bytesToHex(v.docSha256);
  const live = state.vintages.find((x) => x.status.tag !== "Voided" && x.input.label === v.label);
  if (live) {
    const { doc_sha256, value, released_at } = live.input;
    if (bytesToHex(doc_sha256) !== docHex)
      throw new RefusedError(`${series} ${period} ${v.label} already holds a different document`);
    if (value !== v.value || released_at !== v.releasedAt)
      throw new RefusedError(
        `${series} ${period} ${v.label} already holds another reading of this document`,
      );
    log(`${series} ${period} ${v.label}: already proposed with this document`);
    return { status: "already-proposed", attempt: live.attempt };
  }
  const attempt = state.vintages.filter(
    (x) => x.status.tag === "Voided" && x.input.label === v.label,
  ).length;
  const ctx = { networkId: networkId(net.passphrase), oracle: oracleId, series, period, attempt };
  const { message, sigs } = attest(opts.attestorSeeds, ctx, v);
  if (sigs.length < ATTESTOR_THRESHOLD) throw new Error("not enough attestor keys");
  log(
    `attested ${series} ${period} ${v.label} attempt ${attempt}: message ${bytesToHex(message)}, ${sigs.length} signatures`,
  );
  const { record } = await send(
    net,
    `propose ${series} ${period} ${v.label}`,
    oracle.propose({
      series,
      period,
      v: toContractInput(v),
      sigs: sigs.map((s) => ({ index: s.index, sig: Buffer.from(s.sig) })),
    }),
  );
  log(`proposed ${series} ${period} ${v.label}: ${record.hash}`);
  return { status: "proposed", attempt, record };
}
