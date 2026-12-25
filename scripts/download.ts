/** A file as its server sent it, through the curl binary: ALFRED resets the connection for Node's fetch. */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isoSeconds } from "@first-print/core";

export interface Download {
  bytes: Buffer;
  /** What the fixture's index records about it. */
  meta: { retrieved_at: string; http: { status: number; content_type: string | null; last_modified: string | null } };
}

export function download(url: string): Download {
  const tmp = mkdtempSync(join(tmpdir(), "fp-download-"));
  try {
    execFileSync("curl", ["-sS", "--fail-with-body", "--max-time", "60", "--retry", "3", "-D", join(tmp, "h"), "-o", join(tmp, "b"), url]);
    const head = readFileSync(join(tmp, "h"), "utf8").split(/\r?\n\r?\n/).filter(Boolean).at(-1) ?? "";
    const status = Number(/^HTTP\/[\d.]+ (\d{3})/.exec(head)?.[1] ?? 0);
    if (status !== 200) throw new Error(`HTTP ${status} for ${url}`);
    const header = (name: string) => new RegExp(`^${name}: *(.*)$`, "im").exec(head)?.[1]?.trim() ?? null;
    return {
      bytes: readFileSync(join(tmp, "b")),
      meta: {
        retrieved_at: isoSeconds(),
        http: { status, content_type: header("content-type"), last_modified: header("last-modified") },
      },
    };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
