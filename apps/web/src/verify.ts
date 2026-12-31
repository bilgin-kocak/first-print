/**
 * "Verify in your browser": hash the committed copy of BEA's PDF with
 * crypto.subtle and compare it with the memo that Horizon mainnet returns for
 * the Commerce posting. Fails closed: anything unexpected is a failed check.
 */
import { postingByTx, type FixtureDoc } from "./data";
import { sha256Hex } from "./hash";
import { HorizonNotFound, fetchPosting, oldestLedger } from "./horizon";
import { loadPdf } from "./pdf";
import { trouble } from "./trouble";

export interface Check {
  ok: boolean | null;
  check: string;
  detail: string;
}

export interface VerifyResult {
  ok: boolean;
  checks: Check[];
  /** SHA-256 of the PDF, as this browser computed it. */
  fileHash: string;
  /** The memo it was compared with. Missing when no memo could be read. */
  memo?: string;
}

/** A posting's memo and where it was read. Without a memo the check has failed. */
type Memo =
  | { ok: true | null; memo: string; detail: string }
  | { ok: false; memo?: undefined; detail: string };

async function readMemo(txHash: string | undefined, horizon?: string): Promise<Memo> {
  if (!txHash) return { ok: false, detail: "no Commerce posting carries this document’s hash" };
  try {
    const c = await fetchPosting(txHash, horizon);
    if (!c.official)
      return { ok: false, detail: `transaction ${txHash} is not an official posting: ${c.reason}` };
    return {
      ok: true,
      memo: c.posting.memo_hex,
      detail: `Horizon mainnet: self-payment with MEMO_HASH by the Commerce account, ${c.posting.posted_at}, ledger ${c.posting.ledger}`,
    };
  } catch (e) {
    const committed = postingByTx(txHash);
    const from =
      e instanceof HorizonNotFound && committed
        ? await oldestLedger(horizon).catch(() => undefined)
        : undefined;
    if (committed && from !== undefined && committed.ledger < from) {
      return {
        ok: null,
        memo: committed.memo_hex,
        detail:
          `Horizon has dropped its history before ledger ${from}, and this posting is in ledger ${committed.ledger}. ` +
          `So your browser compares with the memo in this repo. \`pnpm fp verify ${txHash}\` reads the posting from SDF’s history archive.`,
      };
    }
    return { ok: false, detail: `couldn’t be read: ${trouble(e)}` };
  }
}

/** Throws only if the page's copy of the PDF can't be loaded. */
export async function verifyInBrowser(doc: FixtureDoc, horizon?: string): Promise<VerifyResult> {
  const fileHash = await sha256Hex(await loadPdf(doc.file));
  const { memo, ...posting } = await readMemo(doc.posting?.tx_hash, horizon);
  const checks: Check[] = [
    {
      ok: true,
      check: "Document hash",
      detail: `sha256(${doc.file}) = ${fileHash}, computed by your browser from this site’s copy of BEA’s PDF`,
    },
    { check: "Commerce posting", ...posting },
  ];
  if (memo !== undefined) {
    const same = fileHash === memo;
    checks.push({
      ok: same,
      check: "Hash = memo",
      detail: `the on-chain memo is ${memo}${same ? "" : `, the document hashes to ${fileHash}: this is not the file Commerce posted`}`,
    });
  }
  return { ok: checks.every((c) => c.ok !== false), checks, fileHash, memo };
}
