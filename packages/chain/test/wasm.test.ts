import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { bytesToHex, sha256 } from "@first-print/core";
import { afterEach, describe, expect, it } from "vitest";
import { CONTRACTS, loadBuiltWasm, type ContractName } from "../src/wasm";

const repo = resolve(__dirname, "../../..");
const roots: string[] = [];
afterEach(() => roots.splice(0).forEach((root) => rmSync(root, { recursive: true })));

/** The interface entries the committed bindings list for a contract, as raw XDR. */
function entries(name: ContractName): Buffer[] {
  const client = readFileSync(join(repo, `packages/bindings/src/${name}/client.ts`), "utf8");
  return [...client.matchAll(/"(AAAA[A-Za-z0-9+/=]+)"/g)].map((m) => Buffer.from(m[1]!, "base64"));
}

/**
 * A wasm module that is nothing but its interface. `padding` changes the bytes and nothing else.
 */
function wasm(spec: Buffer[], padding = ""): Buffer {
  const leb = (n: number): number[] => (n < 128 ? [n] : [(n & 127) | 128, ...leb(n >> 7)]);
  const section = (name: string, body: Buffer) => {
    const content = Buffer.concat([Buffer.from([name.length]), Buffer.from(name), body]);
    return Buffer.concat([Buffer.from([0, ...leb(content.length)]), content]);
  };
  return Buffer.concat([
    Buffer.from([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]),
    section("contractspecv0", Buffer.concat(spec)),
    ...(padding ? [section("padding", Buffer.from(padding))] : []),
  ]);
}

/**
 * A repo with the committed bindings, made from `from(name)`, and a build of the contracts,
 * `built(name)`.
 */
function repoWith(
  from: (name: ContractName) => Buffer,
  built: (name: ContractName) => Buffer,
): string {
  const root = mkdtempSync(join(tmpdir(), "fp-wasm-"));
  roots.push(root);
  mkdirSync(join(root, "target/wasm"), { recursive: true });
  for (const name of CONTRACTS) {
    const dir = join(root, `packages/bindings/src/${name}`);
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, "index.ts"),
      `// Generated from the wasm (sha256 ${bytesToHex(sha256(from(name)))}).\n`,
    );
    writeFileSync(
      join(dir, "client.ts"),
      readFileSync(join(repo, `packages/bindings/src/${name}/client.ts`)),
    );
    writeFileSync(join(root, `target/wasm/fp_${name}.wasm`), built(name));
  }
  return root;
}

const same = (name: ContractName) => wasm(entries(name));
const otherBytes = (name: ContractName) => wasm(entries(name).reverse(), "built on a Mac");

describe("loadBuiltWasm", () => {
  it("takes the build that the bindings were generated from", () => {
    const notes: string[] = [];
    const root = repoWith(same, same);
    expect(Buffer.from(loadBuiltWasm(root).oracle)).toEqual(same("oracle"));
    expect(Object.keys(loadBuiltWasm(root, (note) => notes.push(note)))).toEqual([...CONTRACTS]);
    expect(notes).toEqual([]);
  });

  it("refuses other bytes unless the caller takes any build with the same interface", () => {
    const root = repoWith(same, (name) => (name === "market" ? otherBytes(name) : same(name)));
    expect(() => loadBuiltWasm(root)).toThrow(
      /fp_market\.wasm is [0-9a-f]{64}, the bindings were generated from [0-9a-f]{64}.*Linux/s,
    );
    const notes: string[] = [];
    expect(Buffer.from(loadBuiltWasm(root, (note) => notes.push(note)).market)).toEqual(
      otherBytes("market"),
    );
    expect(notes).toEqual([expect.stringMatching(/fp_market\.wasm.*same interface/)]);
  });

  it("refuses another interface either way", () => {
    const root = repoWith(same, (name) =>
      name === "feed" ? wasm(entries(name).slice(1)) : same(name),
    );
    for (const note of [undefined, () => {}])
      expect(() => loadBuiltWasm(root, note)).toThrow(
        /fp_feed\.wasm.*interface.*pnpm gen:bindings/s,
      );
  });

  it("refuses a file that isn't a contract, and bindings without a hash", () => {
    const junk = repoWith(same, (name) => (name === "note" ? Buffer.from("not wasm") : same(name)));
    expect(() => loadBuiltWasm(junk, () => {})).toThrow(/fp_note\.wasm/);
    const root = repoWith(same, same);
    writeFileSync(join(root, "packages/bindings/src/swap/index.ts"), "// nothing\n");
    expect(() => loadBuiltWasm(root, () => {})).toThrow(
      /swap\/index\.ts has no wasm sha256 header/,
    );
  });
});
