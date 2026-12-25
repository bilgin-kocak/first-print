import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { classifyTransaction } from "@first-print/core";
import {
  SDF_ARCHIVE,
  archivePath,
  archiveTransaction,
  checkpointFor,
  repoRoot,
  xdrRecords,
} from "../src/index";

const root = repoRoot();
const archived = JSON.parse(
  readFileSync(join(root, "fixtures/commerce/archive-postings.json"), "utf8"),
) as {
  postings: Array<{
    tx_hash: string;
    ledger: number;
    posted_at: string;
    memo_hex: string;
    source_sequence: string;
    archive: { checkpoint: string };
  }>;
};

afterEach(() => vi.unstubAllGlobals());

/** Serves fixtures/commerce/archive as if it were SDF's archive. */
function serveArchive() {
  vi.stubGlobal("fetch", async (input: string) => {
    const url = String(input);
    if (!url.startsWith(`${SDF_ARCHIVE}/`)) return new Response("unexpected", { status: 500 });
    try {
      return new Response(
        readFileSync(join(root, "fixtures/commerce/archive", url.slice(SDF_ARCHIVE.length + 1))),
      );
    } catch {
      return new Response("not found", { status: 404 });
    }
  });
}

describe("history archive", () => {
  it("names checkpoints and paths like stellar-core", () => {
    expect(checkpointFor(58670266)).toBe("037f3cbf");
    expect(checkpointFor(63)).toBe("0000003f");
    expect(checkpointFor(64)).toBe("0000007f");
    expect(archivePath("results", "037f3cbf")).toBe("results/03/7f/3c/results-037f3cbf.xdr.gz");
    expect(() => archivePath("ledger", "37f3cbf")).toThrow();
  });

  it("splits record-marked streams and rejects truncation", () => {
    const stream = new Uint8Array([0x80, 0, 0, 2, 7, 8, 0x80, 0, 0, 1, 9]);
    expect([...xdrRecords(stream)].map((r) => [...r])).toEqual([[7, 8], [9]]);
    expect(() => [...xdrRecords(stream.subarray(0, 9))]).toThrow("truncated record");
  });

  for (const p of archived.postings) {
    it(`re-derives the ${p.posted_at} posting from archive records`, async () => {
      serveArchive();
      expect(checkpointFor(p.ledger)).toBe(p.archive.checkpoint);
      const { tx, ops, from } = await archiveTransaction(p.tx_hash, p.ledger);
      expect(from).toBe(`SDF history archive checkpoint ${p.archive.checkpoint}`);
      const c = classifyTransaction(tx, ops);
      expect(c.official).toBe(true);
      if (!c.official) return;
      expect(c.posting).toMatchObject({
        tx_hash: p.tx_hash,
        ledger: p.ledger,
        posted_at: p.posted_at,
        memo_hex: p.memo_hex,
        source_sequence: p.source_sequence,
      });
    });
  }

  it("fails when the transaction is not in the checkpoint", async () => {
    serveArchive();
    await expect(archiveTransaction("00".repeat(32), 58670266)).rejects.toThrow(
      "not in checkpoint 037f3cbf",
    );
  });
});
