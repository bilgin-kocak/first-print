/**
 * "Verify in your browser": hash the committed copy of BEA's PDF with
 * crypto.subtle and compare it with the memo that Horizon mainnet returns for
 * the Commerce posting. Fails closed: anything unexpected is a failed check.
 */
import type { FixtureDoc, Posting } from "./data";
import { postingByTx } from "./data";
import { sha256Hex } from "./hash";
import { HorizonNotFound, fetchPosting } from "./horizon";

export interface Check {
  ok: boolean | null;
  check: string;
  detail: string;
}

export interface VerifyResult {
  ok: boolean;
  checks: Check[];
  /** SHA-256 of the PDF, as this browser computed it. */
  fileHash?: string;
  /** The memo it was compared with. Missing when no memo could be read. */
  memo?: string;
}

export async function verifyInBrowser(
  doc: FixtureDoc,
  opts: { pdfBase?: string; horizon?: string; signal?: AbortSignal } = {},
): Promise<VerifyResult> {
  const checks: Check[] = [];
  const hashes: Pick<VerifyResult, "fileHash" | "memo"> = {};
  const done = () => ({ ok: checks.length > 0 && checks.every((c) => c.ok !== false), checks, ...hashes });

  const res = await fetch(`${opts.pdfBase ?? "pdf/"}${doc.file}`, { signal: opts.signal });
  if (!res.ok) {
    checks.push({ ok: false, check: "Document", detail: `could not load ${doc.file} (${res.status})` });
    return done();
  }
  const hash = await sha256Hex(await res.arrayBuffer());
  hashes.fileHash = hash;
  checks.push({ ok: true, check: "Document hash", detail: `sha256(${doc.file}) = ${hash}, computed by your browser` });

  const txHash = doc.posting?.tx_hash;
  if (!txHash) {
    checks.push({ ok: false, check: "Commerce posting", detail: "no Commerce posting carries this document’s hash" });
    return done();
  }

  let memo: string;
  try {
    const c = await fetchPosting(txHash, opts.horizon, opts.signal);
    if (!c.official) {
      checks.push({ ok: false, check: "Commerce posting", detail: `transaction ${txHash} is not an official posting: ${c.reason}` });
      return done();
    }
    memo = c.posting.memo_hex;
    checks.push({
      ok: true,
      check: "Commerce posting",
      detail: `Horizon mainnet: self-payment with MEMO_HASH by the Commerce account, ${c.posting.posted_at}, ledger ${c.posting.ledger}`,
    });
  } catch (e) {
    const committed: Posting | undefined = postingByTx(txHash);
    if (e instanceof HorizonNotFound && committed?.data_source === "history-archive") {
      memo = committed.memo_hex;
      checks.push({
        ok: null,
        check: "Commerce posting",
        detail:
          "Horizon keeps history only from November 2025, so this posting comes from SDF’s history archive. " +
          `The browser compares with the committed memo; run \`pnpm fp verify ${txHash}\` to re-read it from the archive.`,
      });
    } else {
      checks.push({ ok: false, check: "Commerce posting", detail: `Horizon lookup failed: ${(e as Error).message}` });
      return done();
    }
  }

  hashes.memo = memo;
  checks.push(
    hash === memo
      ? { ok: true, check: "Hash = memo", detail: `the on-chain memo is ${memo}` }
      : {
          ok: false,
          check: "Hash = memo",
          detail: `the on-chain memo is ${memo}, the document hashes to ${hash}: this is not the file Commerce posted`,
        },
  );
  return done();
}
