import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sha256Hex, utf8 } from "@first-print/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { keepOrFetch, recordedDownload } from "./download";

const [OLD, NEW] = [utf8("the committed document"), utf8("the document as it is served now")];
const entry = {
  sha256: sha256Hex(OLD),
  retrieved_at: "2026-12-20T10:00:00Z",
  http: { status: 200 },
};
const fresh = { bytes: NEW, meta: { retrieved_at: "2026-12-25T10:00:00Z", http: { status: 200 } } };

let dir: string;
let path: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "fp-keep-"));
  path = join(dir, "document.pdf");
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

describe("keepOrFetch", () => {
  const fetch = vi.fn(async () => fresh);
  beforeEach(() => fetch.mockClear());

  it("keeps a document that is there, with what was recorded about it", async () => {
    writeFileSync(path, OLD);
    const got = await keepOrFetch(path, recordedDownload(entry), fetch);
    expect(got).toEqual({
      bytes: new Uint8Array(OLD),
      meta: { retrieved_at: entry.retrieved_at, http: entry.http },
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    ["isn't in the index yet", OLD, undefined, false],
    ["is in the index but not on disk", undefined, entry, false],
    ["is to be refreshed", OLD, entry, true],
  ])("fetches one that %s", async (_why, onDisk, known, refresh) => {
    if (onDisk) writeFileSync(path, onDisk);
    expect(await keepOrFetch(path, recordedDownload(known), fetch, refresh)).toBe(fresh);
    expect(new Uint8Array(readFileSync(path))).toEqual(new Uint8Array(NEW));
  });

  it("refuses one that somebody changed, and leaves it as it is", async () => {
    writeFileSync(path, NEW);
    await expect(keepOrFetch(path, recordedDownload(entry), fetch)).rejects.toThrow(
      /document\.pdf was changed since its download/,
    );
    expect(fetch).not.toHaveBeenCalled();
    expect(new Uint8Array(readFileSync(path))).toEqual(new Uint8Array(NEW));
  });
});
