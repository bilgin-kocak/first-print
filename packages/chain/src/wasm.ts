import { readFileSync } from "node:fs";
import { join } from "node:path";
import { bytesToHex, sha256 } from "@first-print/core";

export const CONTRACTS = ["oracle", "market", "feed", "note", "swap"] as const;
export type ContractName = (typeof CONTRACTS)[number];

/** The wasm hash the committed bindings were generated from (their header comment). */
export function bindingsWasmHash(root: string, name: ContractName): string {
  const header = readFileSync(join(root, `packages/bindings/src/${name}/index.ts`), "utf8");
  const hash = /sha256 ([0-9a-f]{64})/.exec(header)?.[1];
  if (!hash) throw new Error(`packages/bindings/src/${name}/index.ts has no wasm sha256 header`);
  return hash;
}

/**
 * Reads target/wasm/fp_<name>.wasm (from `pnpm build:contracts`) and refuses
 * a build that differs from the one the committed bindings describe.
 */
export function loadBuiltWasm(root: string): Record<ContractName, Uint8Array> {
  const out = {} as Record<ContractName, Uint8Array>;
  for (const name of CONTRACTS) {
    const path = `target/wasm/fp_${name}.wasm`;
    const wasm = new Uint8Array(readFileSync(join(root, path)));
    const expected = bindingsWasmHash(root, name);
    const actual = bytesToHex(sha256(wasm));
    if (expected !== actual) {
      throw new Error(`${path} is ${actual}, the bindings were generated from ${expected}. Build with the pinned toolchain (rust-toolchain.toml, Stellar CLI 30.0.1), or run pnpm gen:bindings if you changed a contract`);
    }
    out[name] = wasm;
  }
  return out;
}
