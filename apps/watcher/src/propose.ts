/**
 * propose: submit an attested vintage to the oracle (SPEC §6.2). Idempotent:
 * a label that already holds the same document is reported, not resubmitted.
 * A figure that was thrown out after a challenge isn't put back. The contract
 * would take it, but whoever runs this unattended shouldn't.
 */
import type { Vintage } from "@first-print/bindings/oracle";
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
  const what = `${series} ${period} ${v.label}`;
  const docHex = bytesToHex(v.docSha256);
  const sameDocument = ({ input }: Vintage) => bytesToHex(input.doc_sha256) === docHex;
  const sameReading = ({ input }: Vintage) =>
    input.value === v.value && input.released_at === v.releasedAt;

  const state = await read("period", oracle.period({ series, period }));
  const versions = state.vintages.filter((x) => x.input.label === v.label);
  const live = versions.find((x) => x.status.tag !== "Voided");
  if (live) {
    if (!sameDocument(live)) throw new RefusedError(`${what} already holds a different document`);
    if (!sameReading(live))
      throw new RefusedError(`${what} already holds another reading of this document`);
    log(`${what}: already proposed with this document`);
    return { status: "already-proposed", attempt: live.attempt };
  }
  if (versions.some((x) => sameDocument(x) && sameReading(x)))
    throw new RefusedError(`${what}: this figure was thrown out after a challenge`);
  const attempt = versions.length;
  const ctx = { networkId: networkId(net.passphrase), oracle: oracleId, series, period, attempt };
  const { message, sigs } = attest(opts.attestorSeeds, ctx, v);
  if (sigs.length < ATTESTOR_THRESHOLD) throw new Error("not enough attestor keys");
  log(
    `attested ${what} attempt ${attempt}: message ${bytesToHex(message)}, ${sigs.length} signatures`,
  );
  const { record } = await send(
    net,
    `propose ${what}`,
    oracle.propose({
      series,
      period,
      v: toContractInput(v),
      sigs: sigs.map((s) => ({ index: s.index, sig: Buffer.from(s.sig) })),
    }),
  );
  log(`proposed ${what}: ${record.hash}`);
  return { status: "proposed", attempt, record };
}
