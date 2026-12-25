/**
 * Reads the lcov reports that `pnpm coverage` makes: how often the tests ran each line of each
 * file.
 */
import { relative, resolve } from "node:path";

/** Line number → how often it ran. Lines without code aren't in it. */
export type Lines = Map<number, number>;

/** One entry per file, by its path from `root`. A file that two crates include counts once. */
export function readLcov(report: string, root: string): Map<string, Lines> {
  const files = new Map<string, Lines>();
  let lines: Lines | undefined;
  for (const row of report.split("\n")) {
    if (row.startsWith("SF:")) {
      const path = relative(root, resolve(root, row.slice(3).trim()));
      lines = files.get(path) ?? new Map();
      files.set(path, lines);
    } else if (row.startsWith("DA:")) {
      const [line, times] = row.slice(3).split(",").map(Number);
      if (
        !lines ||
        line === undefined ||
        times === undefined ||
        Number.isNaN(line) ||
        Number.isNaN(times)
      )
        throw new Error(`not an lcov row: ${row}`);
      lines.set(line, Math.max(times, lines.get(line) ?? 0));
    }
  }
  return files;
}

/**
 * The lines of a contract, without the attributes such as `#[contracttype]`
 * where the SDK's macros put code that only a wasm build uses.
 */
export function ownLines(lines: Lines, source: string): Lines {
  const text = source.split("\n");
  return new Map(
    [...lines].filter(([line]) => !text[line - 1]?.trimStart().startsWith("#[contract")),
  );
}

export const neverRun = (lines: Lines): number[] =>
  [...lines].filter(([, times]) => times === 0).map(([line]) => line);
