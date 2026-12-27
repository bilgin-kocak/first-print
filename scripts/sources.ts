/**
 * How the evidence scripts read public sources and write what they found to fixtures/. All of it
 * goes through the curl binary.
 */
import { execFile, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";
import { pdfToPages } from "@first-print/core/extract";
import { repoRoot } from "@first-print/watcher";

const MAX_BYTES = 1 << 26;

export function curl(url: string, body?: unknown): Buffer {
  const post =
    body === undefined ? [] : ["-H", "content-type: application/json", "--data-binary", "@-"];
  return execFileSync(
    "curl",
    ["-sS", "--fail", "--compressed", "--max-time", "60", "--retry", "3", ...post, url],
    {
      input: body === undefined ? undefined : JSON.stringify(body),
      maxBuffer: MAX_BYTES,
    },
  );
}

export const json = <T>(url: string, body?: unknown) =>
  JSON.parse(curl(url, body).toString("utf8")) as T;

const pdfText = async (pdf: Buffer) => (await pdfToPages(new Uint8Array(pdf))).join(" ");

/** A PDF's hash and its text. */
export async function document(
  url: string,
): Promise<{ url: string; sha256: string; text: string }> {
  const pdf = curl(url);
  return { url, sha256: createHash("sha256").update(pdf).digest("hex"), text: await pdfText(pdf) };
}

/**
 * The text of the PDF at each address, four downloads at a time. The value is undefined where the
 * server has no such file.
 */
export async function pdfTexts(urls: readonly string[]): Promise<Map<string, string | undefined>> {
  const texts = new Map<string, string | undefined>(urls.map((url) => [url, undefined]));
  const queue = [...urls];
  const readNext = async () => {
    for (let url = queue.shift(); url; url = queue.shift()) {
      const args = ["-sS", "--max-time", "60", "--retry", "3", "-w", "%{http_code}", url];
      const { stdout } = await promisify(execFile)("curl", args, {
        encoding: "buffer",
        maxBuffer: MAX_BYTES,
      });
      const status = stdout.subarray(-3).toString("latin1");
      if (status === "200") texts.set(url, await pdfText(stdout.subarray(0, -3)));
      else if (status !== "403" && status !== "404") throw new Error(`${url} answered ${status}`);
    }
  };
  await Promise.all([readNext(), readNext(), readNext(), readNext()]);
  return texts;
}

export const KALSHI = "https://api.elections.kalshi.com/trade-api/v2";

/**
 * Kalshi's public API counts requests per address, and others may share ours. When the budget is
 * spent it says so, and some seconds later it answers.
 */
export async function kalshi<T>(path: string): Promise<T> {
  for (let left = 40; ; left--) {
    const args = [
      "-sS",
      "--compressed",
      "--max-time",
      "60",
      "-w",
      "\n%{http_code}",
      `${KALSHI}/${path}`,
    ];
    const reply = execFileSync("curl", args, { encoding: "utf8", maxBuffer: MAX_BYTES });
    const status = reply.slice(-3);
    if (status === "200") return JSON.parse(reply.slice(0, -4)) as T;
    if (status !== "429" || left === 0) throw new Error(`Kalshi answered ${status} for ${path}`);
    await sleep(6000);
  }
}

/**
 * Writes `value` under fixtures/. Lists of plain values stay on one line, so a table of them reads
 * as rows.
 */
export function writeFixture(path: string, value: object): void {
  const file = join(repoRoot(), "fixtures", path);
  mkdirSync(dirname(file), { recursive: true });
  const rows = JSON.stringify(value, null, 2).replace(
    /\[\n\s+([^[\]{}]+?)\n\s+\]/g,
    (_, list: string) => `[${list.replace(/,\n\s+/g, ", ")}]`,
  );
  writeFileSync(file, `${rows}\n`);
}
