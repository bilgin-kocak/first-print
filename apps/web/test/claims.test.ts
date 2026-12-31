/** What a visitor signs with the published keys has to be what the oracle's contract checks. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { bytesToHex, hexToBytes } from "@first-print/core";
import { describe, expect, it } from "vitest";
import { netOf } from "../src/chain";
import { claimToSign } from "../src/claims";
import { deploymentOf } from "./builders";
import { ROOT } from "./helpers";

interface Vector {
  name: string;
  network_passphrase: string;
  oracle: string;
  series: string;
  period: number;
  label: string;
  attempt: number;
  value: string;
  released_at: string;
  doc_sha256_hex: string;
  tier: "GovAnchored" | "AttestedOnly";
  anchor_tx_hex: string;
  anchor_ledger: number;
  anchor_posted_at: string;
  extractor_hex: string;
  message_hex: string;
}
const { cases } = JSON.parse(readFileSync(join(ROOT, "fixtures/vectors/claims.json"), "utf8")) as {
  cases: Vector[];
};
const testnet = netOf(deploymentOf());
const first = cases.filter((c) => c.attempt === 0 && c.network_passphrase === testnet.passphrase);

describe("claimToSign", () => {
  it.each(first.map((c) => [c.name, c] as const))("gives Rust's message for %s", (_name, c) => {
    const message = claimToSign(testnet, c.oracle, c, {
      label: c.label,
      value: BigInt(c.value),
      released_at: BigInt(c.released_at),
      doc_sha256: hexToBytes(c.doc_sha256_hex),
      anchor: {
        tier: { tag: c.tier, values: undefined },
        tx_hash: hexToBytes(c.anchor_tx_hex),
        ledger: c.anchor_ledger,
        posted_at: BigInt(c.anchor_posted_at),
      },
      extractor: hexToBytes(c.extractor_hex),
    });
    expect(bytesToHex(message)).toBe(c.message_hex);
  });

  it("is checked with a figure of either tier", () => {
    expect(new Set(first.map((c) => c.tier)).size).toBe(2);
  });
});
