/**
 * pnpm coverage — runs both test suites and counts which lines of the code they
 * reach. Exits 1 if a test fails, if a line of a contract is never run, or if a
 * TypeScript package falls below its floor.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { neverRun, ownLines, readLcov, type Lines } from "./lcov";

/**
 * The lines, in percent, that the tests have to reach. `core` holds the rules. Most of what is
 * left out elsewhere talks to a network, and `pnpm demo:local` runs that. It runs the scripts too,
 * so they have no floor.
 */
const FLOORS: Record<string, number> = {
  "packages/core": 99,
  "packages/chain": 80,
  "apps/watcher": 90,
  "apps/cli": 65,
  "apps/web": 93,
};

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "target/coverage");
mkdirSync(out, { recursive: true });

function run(command: string, args: string[]): void {
  console.log(`$ ${command} ${args.join(" ")}`);
  const { status, error } = spawnSync(command, args, {
    cwd: root,
    stdio: ["ignore", "ignore", "inherit"],
  });
  if (status === 0) return;
  console.error(`❌ ${error?.message ?? `${command} failed. Run it by itself to see why.`}`);
  process.exit(1);
}

const report = (file: string) => readLcov(readFileSync(join(out, file), "utf8"), root);
const count = (n: number) => n.toLocaleString("en-US");

/** False if a line of a contract is never run. */
function contracts(): boolean {
  const notContracts =
    "/(rustc|\\.cargo|\\.rustup|tests)/|fp-testkit|/src/(test|vectors|invariants)\\.rs$";
  const lcov = [
    "--lcov",
    "--output-path",
    join(out, "contracts.lcov"),
    "--no-default-ignore-filename-regex",
    "--ignore-filename-regex",
    notContracts,
  ];
  run("cargo", ["llvm-cov", "--workspace", "--locked", ...lcov]);
  const files = [...report("contracts.lcov")].map(([file, lines]) => ({
    file,
    lines: ownLines(lines, readFileSync(join(root, file), "utf8")),
  }));
  const missed = files.flatMap(({ file, lines }) =>
    neverRun(lines).map((line) => `${file}:${line}`),
  );
  for (const line of missed) console.error(`❌ no test runs ${line}`);
  if (missed.length === 0)
    console.log(
      `✅ contracts: the tests run every line (${count(files.reduce((n, f) => n + f.lines.size, 0))} lines in ${files.length} files)`,
    );
  return missed.length === 0;
}

/** False if a package is below its floor. */
function typescript(): boolean {
  run("pnpm", ["exec", "vitest", "run", "--coverage"]);
  const packages = new Map<string, Lines[]>();
  for (const [file, lines] of report("typescript/lcov.info")) {
    const [top, name] = file.split("/");
    const of = top === "scripts" ? top : `${top}/${name}`;
    packages.set(of, [...(packages.get(of) ?? []), lines]);
  }
  let enough = true;
  for (const name of new Set([...Object.keys(FLOORS), ...packages.keys()])) {
    const files = packages.get(name) ?? [];
    const lines = files.reduce((n, f) => n + f.size, 0);
    const share = lines
      ? (100 * (lines - files.reduce((n, f) => n + neverRun(f).length, 0))) / lines
      : 0;
    const floor = FLOORS[name];
    const below = floor !== undefined && share < floor;
    enough &&= !below;
    console.log(
      `${floor === undefined ? "  " : below ? "❌" : "✅"} ${name}: ${share.toFixed(1)}% of ${count(lines)} lines${floor === undefined ? "" : `, at least ${floor}% needed`}`,
    );
  }
  return enough;
}

const both = [contracts(), typescript()];
process.exit(both.every(Boolean) ? 0 : 1);
