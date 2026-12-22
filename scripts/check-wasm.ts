/**
 * pnpm check:wasm — after `pnpm build:contracts`, checks that the wasm just
 * built is byte-for-byte the one the committed bindings (and so the deployed
 * contracts) came from. Exits 1 otherwise.
 */
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CONTRACTS, bindingsWasmHash, loadBuiltWasm } from "@first-print/chain";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const missing = CONTRACTS.map((name) => `target/wasm/fp_${name}.wasm`).filter((path) => !existsSync(resolve(root, path)));
if (missing.length) {
  console.error(`❌ ${missing.join(" and ")} not built yet: run pnpm build:contracts first`);
  process.exit(1);
}
try {
  loadBuiltWasm(root);
  for (const name of CONTRACTS) console.log(`✅ target/wasm/fp_${name}.wasm = ${bindingsWasmHash(root, name)}`);
} catch (e) {
  console.error(`❌ ${(e as Error).message}`);
  process.exit(1);
}
