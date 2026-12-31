/** What the oracle's attestors sign. */
import type { VintageInput } from "@first-print/bindings/oracle";
import type { Net } from "@first-print/chain/network";
import { claimMessage, encodeClaim, networkId } from "@first-print/core";

/** What an attestor would sign to put `v` on record, as the first attempt at its label. */
export const claimToSign = (
  net: Net,
  oracle: string,
  at: { series: string; period: number },
  v: VintageInput,
): Uint8Array =>
  claimMessage(
    encodeClaim(
      { networkId: networkId(net.passphrase), oracle, ...at, attempt: 0 },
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
  );
