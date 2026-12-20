/**
 * attest: build the vintage the extraction describes and sign its canonical
 * claim with the attestor keys (SPEC §6.2). In this version one operator
 * holds every attestor key; see docs/TRUST_MODEL.md.
 */
import {
  attestedOnlyAnchor,
  claimMessage,
  encodeClaim,
  extractorHash,
  hexToBytes,
  signMessage,
  type ClaimContext,
  type PayemsExtraction,
  type VintageInput,
} from "@first-print/core";
import type { GdpExtraction } from "@first-print/core/extract";
import type { VintageInput as ContractVintageInput } from "@first-print/bindings/oracle";

export interface AnchorSource {
  tx_hash: string;
  ledger: number;
  /** ISO timestamp of the Commerce posting. */
  posted_at: string;
}

export function unixSeconds(iso: string): bigint {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms) || ms % 1000 !== 0) throw new Error(`not a whole-second timestamp: ${iso}`);
  return BigInt(ms / 1000);
}

/** A government-anchored GDP vintage from an extraction and the Commerce posting of its hash. */
export function gdpVintage(ex: GdpExtraction, docSha256Hex: string, posting: AnchorSource): VintageInput {
  return {
    label: ex.label,
    value: ex.value,
    releasedAt: BigInt(ex.releasedAt),
    docSha256: hexToBytes(docSha256Hex),
    anchor: {
      tier: "GovAnchored",
      txHash: hexToBytes(posting.tx_hash),
      ledger: posting.ledger,
      postedAt: unixSeconds(posting.posted_at),
    },
    extractor: extractorHash(ex.extractor),
  };
}

/** An attested-only payroll vintage: no government hash exists, so the anchor is all zeros (PLAN C10). */
export function payemsVintage(
  ex: Extract<PayemsExtraction, { ok: true }>,
  label: string,
  releasedAt: number,
  docSha256Hex: string,
): VintageInput {
  return {
    label,
    value: ex.value,
    releasedAt: BigInt(releasedAt),
    docSha256: hexToBytes(docSha256Hex),
    anchor: attestedOnlyAnchor(),
    extractor: extractorHash(ex.extractor),
  };
}

export interface Attestation {
  index: number;
  sig: Uint8Array;
}

/** Signs the claim with each attestor seed; index i is the key's position in the oracle's set. */
export function attest(
  seeds: readonly Uint8Array[],
  ctx: ClaimContext,
  v: VintageInput,
): { claim: Uint8Array; message: Uint8Array; sigs: Attestation[] } {
  const claim = encodeClaim(ctx, v);
  const message = claimMessage(claim);
  const sigs = seeds.map((seed, index) => ({ index, sig: signMessage(seed, message) }));
  return { claim, message, sigs };
}

/** The generated client's shape for `VintageInput`. */
export function toContractInput(v: VintageInput): ContractVintageInput {
  return {
    label: v.label,
    value: v.value,
    released_at: v.releasedAt,
    doc_sha256: Buffer.from(v.docSha256),
    anchor: {
      tier: { tag: v.anchor.tier, values: undefined },
      tx_hash: Buffer.from(v.anchor.txHash),
      ledger: v.anchor.ledger,
      posted_at: v.anchor.postedAt,
    },
    extractor: Buffer.from(v.extractor),
  };
}
