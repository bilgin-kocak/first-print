/**
 * pnpm check:sdk [version …] — does examples/first_print.rs, the file that
 * other contracts copy, work with their version of soroban-sdk? Builds one
 * small contract (contracts/oracle/tests/any_sdk/ask.rs) with each version, the
 * way its author would, and lets every build ask the real oracle in Soroban's
 * test host. Exits 1 if one of them doesn't build or gets another answer.
 */
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * The newest release of every major version since 22 on Dec 25, 2026, and the one that this repo
 * uses. There is no 24.
 */
const VERSIONS = [
  "22.0.11",
  "23.5.3",
  "25.3.2",
  "26.1.1",
  "27.0.6",
  "28.0.0",
  "29.0.1",
  "30.0.0",
  "30.1.0",
];

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "target/any-sdk");

/** The release profile is the one that Stellar's own template has. */
const manifest = (version: string) => `[package]
name = "ask"
version = "0.0.0"
edition = "2021"

[lib]
crate-type = ["cdylib"]

[dependencies]
soroban-sdk = "=${version}"

[profile.release]
opt-level = "z"
overflow-checks = true
debug = 0
strip = "symbols"
debug-assertions = false
panic = "abort"
codegen-units = 1
lto = true

[workspace]
`;

/**
 * Runs a command to its end and returns what it printed. Shows it and stops when the command fails.
 */
function run(what: string, command: string, args: string[], env: NodeJS.ProcessEnv): string {
  const { status, error, stdout, stderr } = spawnSync(command, args, {
    cwd: root,
    env: { ...process.env, ...env },
    encoding: "utf8",
  });
  if (status === 0) return stdout;
  console.error(error?.message ?? `${stdout}\n${stderr}`);
  console.error(`❌ ${what}`);
  process.exit(1);
}

/** Builds the contract with one version of the SDK and returns the wasm file. */
function build(version: string): string {
  const dir = join(out, version);
  mkdirSync(join(dir, "src"), { recursive: true });
  writeFileSync(join(dir, "Cargo.toml"), manifest(version));
  writeFileSync(
    join(dir, "src/lib.rs"),
    "#![no_std]\n#![deny(warnings)]\n\nmod ask;\nmod first_print;\n",
  );
  copyFileSync(join(root, "contracts/oracle/tests/any_sdk/ask.rs"), join(dir, "src/ask.rs"));
  copyFileSync(join(root, "examples/first_print.rs"), join(dir, "src/first_print.rs"));
  // One target directory for all of them: what they share is compiled once.
  run(
    `soroban-sdk ${version}: the contract doesn't build`,
    "stellar",
    ["contract", "build", "--manifest-path", join(dir, "Cargo.toml"), "--out-dir", dir],
    {
      CARGO_TARGET_DIR: join(out, "target"),
    },
  );
  return join(dir, "ask.wasm");
}

const versions = process.argv.length > 2 ? process.argv.slice(2) : VERSIONS;
const wasm = versions.map((version) => {
  const file = build(version);
  console.log(
    `soroban-sdk ${version}: built, ${statSync(file).size.toLocaleString("en-US")} bytes`,
  );
  return file;
});

const test = ["test", "-p", "fp-oracle", "--test", "any_sdk", "--", "--ignored", "--nocapture"];
const printed = run("a contract got another answer from the oracle", "cargo", test, {
  FP_ASK_WASM: wasm.join(":"),
});
const silent = versions.filter((_, i) => !printed.includes(`asked by ${wasm[i]}\n`));
if (silent.length) {
  console.error(`❌ the test asked nothing with soroban-sdk ${silent.join(", ")}`);
  process.exit(1);
}
console.log(
  `✅ ${versions.length} builds of the same contract read the oracle through examples/first_print.rs`,
);
