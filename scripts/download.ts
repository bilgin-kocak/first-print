/** How the documents in fixtures/ are fetched, and kept. */
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { isoSeconds, sha256Hex } from "@first-print/core";
import { FetchError, HttpError } from "@first-print/watcher";

export interface Download {
  bytes: Uint8Array;
  /** What the fixture's index records about it. */
  meta: {
    retrieved_at: string;
    http: { status: number; content_type: string | null; last_modified: string | null };
  };
}

/**
 * A file as its server sent it, through the curl binary: ALFRED resets the connection for Node's
 * fetch.
 */
export function download(url: string): Download {
  const tmp = mkdtempSync(join(tmpdir(), "fp-download-"));
  try {
    const curl = spawnSync(
      "curl",
      ["-sS", "--max-time", "60", "--retry", "3", "-D", join(tmp, "h"), "-o", join(tmp, "b"), url],
      { encoding: "utf8" },
    );
    if (curl.error) throw curl.error;
    if (curl.status !== 0)
      throw new FetchError(url, `no answer from ${url}: ${curl.stderr.trim()}`);
    const head =
      readFileSync(join(tmp, "h"), "utf8")
        .split(/\r?\n\r?\n/)
        .filter(Boolean)
        .at(-1) ?? "";
    const status = Number(/^HTTP\/[\d.]+ (\d{3})/.exec(head)?.[1] ?? 0);
    if (status !== 200) throw new HttpError(url, status);
    const header = (name: string) =>
      new RegExp(`^${name}: *(.*)$`, "im").exec(head)?.[1]?.trim() ?? null;
    return {
      bytes: new Uint8Array(readFileSync(join(tmp, "b"))),
      meta: {
        retrieved_at: isoSeconds(),
        http: {
          status,
          content_type: header("content-type"),
          last_modified: header("last-modified"),
        },
      },
    };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

type Fetched<M> = { bytes: Uint8Array; meta: M };

/**
 * A document of fixtures/ with what its index says about the download. One that is there stays,
 * unless the script was started with --refresh, so a rerun never silently swaps it. It also has to
 * be the one that was downloaded.
 */
export async function keepOrFetch<M>(
  path: string,
  recorded: { sha256: string; meta: M } | undefined,
  fetch: () => Fetched<M> | Promise<Fetched<M>>,
  refresh = process.argv.includes("--refresh"),
): Promise<Fetched<M>> {
  if (recorded && existsSync(path) && !refresh) {
    const bytes = new Uint8Array(readFileSync(path));
    const sha256 = sha256Hex(bytes);
    if (sha256 !== recorded.sha256)
      throw new Error(
        `${path} was changed since its download: its hash is ${sha256}, not ${recorded.sha256}`,
      );
    return { bytes, meta: recorded.meta };
  }
  const got = await fetch();
  writeFileSync(path, got.bytes);
  console.log(`downloaded ${basename(path)} (${got.bytes.length} bytes)`);
  return got;
}

/** What an index records about a file's download, as `keepOrFetch` takes it. */
export function recordedDownload<H>(
  entry: { sha256: string; retrieved_at: string; http: H } | undefined,
) {
  return (
    entry && { sha256: entry.sha256, meta: { retrieved_at: entry.retrieved_at, http: entry.http } }
  );
}
