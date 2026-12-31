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
  unixSeconds,
  type ClaimContext,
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

/** A government-anchored GDP vintage from an extraction and the Commerce posting of its hash. */
export function gdpVintage(
  ex: GdpExtraction,
  docSha256Hex: string,
  posting: AnchorSource,
): VintageInput {
  return {
    label: ex.label,
    value: ex.value,
    releasedAt: BigInt(ex.releasedAt),
    docSha256: hexToBytes(docSha256Hex),
    anchor: {
      tier: "GovAnchored",
      txHash: hexToBytes(posting.tx_hash),
      ledger: posting.ledger,
      postedAt: BigInt(unixSeconds(posting.posted_at)),
    },
    extractor: extractorHash(ex.extractor),
  };
}

/** A figure that no government hash backs, so its anchor is all zeros (PLAN C10). */
export interface AttestedFigure {
  series: string;
  period: number;
  label: string;
  value: bigint;
  /** Unix seconds */
  releasedAt: number;
  docSha256: string;
  extractor: string;
}

export function attestedOnlyVintage(f: AttestedFigure): VintageInput {
  return {
    label: f.label,
    value: f.value,
    releasedAt: BigInt(f.releasedAt),
    docSha256: hexToBytes(f.docSha256),
    anchor: attestedOnlyAnchor(),
    extractor: extractorHash(f.extractor),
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

/** What the oracle holds, in our own shape. */
export function fromContractInput(v: ContractVintageInput): VintageInput {
  const { tier, tx_hash, ledger, posted_at } = v.anchor;
  return {
    label: v.label,
    value: v.value,
    releasedAt: v.released_at,
    docSha256: v.doc_sha256,
    anchor: { tier: tier.tag, txHash: tx_hash, ledger, postedAt: posted_at },
    extractor: v.extractor,
  };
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
