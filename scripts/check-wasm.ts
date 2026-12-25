/**
 * pnpm check:wasm [--interface] — after `pnpm build:contracts`, checks that the
 * wasm just built is byte-for-byte the one the committed bindings (and so the
 * deployed contracts) came from. With --interface a build with other bytes
 * passes when its interface is the same. Exits 1 otherwise.
 */
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CONTRACTS, bindingsWasmHash, loadBuiltWasm } from "@first-print/chain";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const missing = CONTRACTS.map((name) => `target/wasm/fp_${name}.wasm`).filter(
  (path) => !existsSync(resolve(root, path)),
);
if (missing.length) {
  console.error(`❌ ${missing.join(" and ")} not built yet: run pnpm build:contracts first`);
  process.exit(1);
}
try {
  const others: string[] = [];
  loadBuiltWasm(
    root,
    process.argv.includes("--interface") ? (note) => others.push(note) : undefined,
  );
  for (const name of CONTRACTS) {
    const path = `target/wasm/fp_${name}.wasm`;
    console.log(
      `✅ ${others.find((note) => note.startsWith(path)) ?? `${path} = ${bindingsWasmHash(root, name)}`}`,
    );
  }
} catch (e) {
  console.error(`❌ ${(e as Error).message}`);
  process.exit(1);
}
