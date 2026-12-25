import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SCRIPT = fileURLToPath(new URL("commit-results.sh", import.meta.url));
let dir: string;
let env: NodeJS.ProcessEnv;

const git = (where: string, ...args: string[]) =>
  execFileSync("git", args, { cwd: join(dir, where), env, encoding: "utf8", stdio: "pipe" }).trim();
const write = (where: string, file: string, text: string) =>
  writeFileSync(join(dir, where, file), text);
const read = (where: string, file: string) => readFileSync(join(dir, where, file), "utf8");
/**
 * What another run does meanwhile: it changes a file and the document generated from all of them.
 */
const other = (file: string, text: string) => {
  git("other", "pull", "-q", "origin", "main");
  write("other", file, text);
  execFileSync("pnpm", ["-s", "readme"], { cwd: join(dir, "other"), env });
  git("other", "add", ".");
  git("other", "commit", "-qm", "another run");
  git("other", "push", "-q", "origin", "HEAD:main");
};
const commit = () =>
  spawnSync("bash", [SCRIPT, "chore(live): our run"], {
    cwd: join(dir, "ours"),
    env,
    encoding: "utf8",
  });
const pushed = () => {
  git("other", "fetch", "-q", "origin", "main");
  git("other", "reset", "-q", "--hard", "origin/main");
  return {
    log: git("other", "log", "--format=%s").split("\n"),
    readme: read("other", "README.md"),
    asked: existsSync(join(dir, "gh.log")) ? read(".", "gh.log").trim().split("\n") : [],
  };
};

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "fp-commit-"));
  const name = "test";
  env = {
    ...process.env,
    PATH: `${join(dir, "bin")}${delimiter}${process.env.PATH}`,
    BRANCH: "main",
    WAITS: "0 0 0",
    DIR: dir,
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_AUTHOR_NAME: name,
    GIT_AUTHOR_EMAIL: "test@example.com",
    GIT_COMMITTER_NAME: name,
    GIT_COMMITTER_EMAIL: "test@example.com",
  };
  mkdirSync(join(dir, "bin"));
  const tool = (file: string, lines: string[]) => {
    writeFileSync(
      join(dir, "bin", file),
      ["#!/usr/bin/env bash", "set -e", ...lines, ""].join("\n"),
    );
    chmodSync(join(dir, "bin", file), 0o755);
  };
  // `pnpm readme`: a document made of all the data. `$DIR/race` is a push that arrives just after
  // our pull.
  tool("pnpm", [
    'if [ -e "$DIR/broken" ]; then echo half-written > README.md; exit 1; fi',
    "cat deployments/* > README.md",
    'if [ -e "$DIR/race" ]; then mv "$DIR/race" "$DIR/raced"; git -C "$DIR/other" push -q origin HEAD:main; fi',
  ]);
  tool("gh", ['echo "$*" >> "$DIR/gh.log"']);

  execFileSync("git", ["init", "-q", "--bare", "-b", "main", join(dir, "origin")], { env });
  execFileSync("git", ["clone", "-q", join(dir, "origin"), join(dir, "other")], {
    env,
    stdio: "pipe",
  });
  for (const d of ["deployments", "ops/live", "docs"])
    mkdirSync(join(dir, "other", d), { recursive: true });
  write("other", "deployments/a.json", "a0\n");
  write("other", "deployments/b.json", "b0\n");
  write("other", "ops/live/log", "log\n");
  write("other", "docs/doc.md", "doc\n");
  write("other", "README.md", "a0\nb0\n");
  git("other", "add", ".");
  git("other", "commit", "-qm", "start");
  git("other", "push", "-q", "origin", "HEAD:main");
  execFileSync(
    "git",
    ["clone", "-q", "--depth", "1", `file://${join(dir, "origin")}`, join(dir, "ours")],
    { env },
  );
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("commit-results.sh", () => {
  it("pushes the results with the documents made from them, and asks for the site's update", () => {
    write("ours", "deployments/a.json", "a1\n");
    expect(commit().status).toBe(0);
    expect(pushed()).toEqual({
      log: ["chore(live): our run", "start"],
      readme: "a1\nb0\n",
      asked: ["workflow run web.yml --ref main"],
    });
  });

  it("commits a log on its own without touching the site, and nothing without changes", () => {
    expect(commit()).toMatchObject({ status: 0, stdout: "nothing to commit\n" });
    write("ours", "ops/live/log", "more\n");
    expect(commit().status).toBe(0);
    expect(pushed()).toMatchObject({ log: ["chore(live): our run", "start"], asked: [] });
  });

  it("doesn't conflict over a document that another run has generated too", () => {
    write("ours", "deployments/a.json", "a1\n");
    other("deployments/b.json", "b1\n");
    expect(commit().status).toBe(0);
    expect(pushed()).toMatchObject({
      log: ["chore(live): our run", "another run", "start"],
      readme: "a1\nb1\n",
    });
  });

  it("starts over when another run pushes between our pull and our push", () => {
    write("ours", "deployments/a.json", "a1\n");
    write("other", "deployments/b.json", "b1\n");
    write("other", "README.md", "a0\nb1\n");
    git("other", "commit", "-qam", "another run");
    write(".", "race", "");
    expect(commit().status).toBe(0);
    expect(existsSync(join(dir, "raced"))).toBe(true);
    expect(pushed()).toMatchObject({
      log: ["chore(live): our run", "another run", "start"],
      readme: "a1\nb1\n",
    });
  });

  it("pushes nothing and fails when both runs changed the same record", () => {
    write("ours", "deployments/a.json", "a1\n");
    other("deployments/a.json", "a2\n");
    const r = commit();
    expect(r.status).toBe(1);
    expect(r.stdout).toContain("::error::could not push the results to main");
    expect(pushed()).toMatchObject({
      log: ["another run", "start"],
      readme: "a2\nb0\n",
      asked: [],
    });
    // No rebase is left half-done, so a next step sees our commit as it was.
    expect(git("ours", "status", "--porcelain")).toBe("");
    expect(git("ours", "log", "-1", "--format=%s")).toBe("chore(live): our run");
    expect(read("ours", "deployments/a.json")).toBe("a1\n");
  });

  it("still pushes the results when the documents can't be generated", () => {
    write("ours", "deployments/a.json", "a1\n");
    write(".", "broken", "");
    const r = commit();
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("::warning::the generated documents are not up to date");
    expect(pushed()).toMatchObject({ log: ["chore(live): our run", "start"], readme: "a0\nb0\n" });
  });
});
