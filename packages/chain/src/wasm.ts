import { readFileSync } from "node:fs";
import { join } from "node:path";
import { bytesToHex, sha256 } from "@first-print/core";
import { contract } from "@stellar/stellar-sdk";

export const CONTRACTS = [
  "oracle",
  "market",
  "feed",
  "witness",
  "note",
  "swap",
  "cover",
  "aid",
] as const;
export type ContractName = (typeof CONTRACTS)[number];

/** The wasm hash the committed bindings were generated from (their header comment). */
export function bindingsWasmHash(root: string, name: ContractName): string {
  const header = readFileSync(join(root, `packages/bindings/src/${name}/index.ts`), "utf8");
  const hash = /sha256 ([0-9a-f]{64})/.exec(header)?.[1];
  if (!hash) throw new Error(`packages/bindings/src/${name}/index.ts has no wasm sha256 header`);
  return hash;
}

/**
 * The interface in the committed bindings: base64 XDR of every function, type and error, in
 * alphabetical order.
 */
function bindingsInterface(root: string, name: ContractName): string[] {
  const client = readFileSync(join(root, `packages/bindings/src/${name}/client.ts`), "utf8");
  const list = /new Spec\(\[([^\]]*)\]/.exec(client)?.[1] ?? "";
  return [...list.matchAll(/"([^"]+)"/g)].map((m) => m[1]!).sort();
}

/** The same list, read from a built contract. */
function wasmInterface(path: string, wasm: Uint8Array): string[] {
  try {
    return contract.Spec.fromWasm(wasm)
      .entries.map((e) => e.toXDR("base64"))
      .sort();
  } catch (e) {
    throw new Error(
      `${path} has no contract interface: ${(e as Error).message}. Run pnpm build:contracts`,
      { cause: e },
    );
  }
}

/**
 * Reads target/wasm/fp_<name>.wasm (from `pnpm build:contracts`) and checks it
 * against the committed bindings.
 *
 * The bindings name the exact build they came from, on Linux x86_64. The same
 * toolchain can give other bytes on another platform, with the same interface.
 * The live deployment and `pnpm check:wasm` refuse those. A caller that only
 * needs its bindings to fit, like the demo, passes `otherBuild` and is told.
 */
export function loadBuiltWasm(
  root: string,
  otherBuild?: (note: string) => void,
): Record<ContractName, Uint8Array> {
  const out = {} as Record<ContractName, Uint8Array>;
  for (const name of CONTRACTS) {
    const path = `target/wasm/fp_${name}.wasm`;
    const wasm = new Uint8Array(readFileSync(join(root, path)));
    const expected = bindingsWasmHash(root, name);
    const actual = bytesToHex(sha256(wasm));
    if (expected !== actual) {
      if (wasmInterface(path, wasm).join() !== bindingsInterface(root, name).join()) {
        throw new Error(
          `${path} has another interface than packages/bindings/src/${name}. Run pnpm gen:bindings if you changed the contract`,
        );
      }
      if (!otherBuild) {
        throw new Error(
          `${path} is ${actual}, the bindings were generated from ${expected}. Build on Linux x86_64 with the pinned toolchain (rust-toolchain.toml, Stellar CLI 30.0.1), or run pnpm gen:bindings if you changed a contract`,
        );
      }
      otherBuild(`${path} is ${actual}: other bytes than the committed build, the same interface`);
    }
    out[name] = wasm;
  }
  return out;
}
