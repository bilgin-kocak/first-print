/**
 * A link in the documents or on the site to a file, a heading or a part of the page that isn't
 * there fails here.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(__dirname, "../..");
const read = (path: string) => readFileSync(join(root, path), "utf8");
const list = (dir: string, end: string) =>
  readdirSync(join(root, dir))
    .filter((f) => f.endsWith(end))
    .map((f) => join(dir, f));

const REPO = "https://github.com/bilgin-kocak/first-print";
const SITE = "https://bilgin-kocak.github.io/first-print/";
const documents = [
  ...list(".", ".md"),
  "scripts/README.md",
  "ops/README.md",
  ...list("docs", ".md"),
];
const pages = [
  ...list("apps/web/src", ".ts"),
  ...list("apps/web/src", ".tsx"),
  ...list("apps/web/src/components", ".tsx"),
]
  .map(read)
  .join("\n");

/** The names GitHub gives a document's headings. */
function headings(path: string): string[] {
  const text = read(path).replace(/^```[\s\S]*?^```/gm, "");
  return [...text.matchAll(/^#{1,6} (.+)$/gm)].map(([, h]) =>
    h!
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s_-]/gu, "")
      .trim()
      .replace(/\s/g, "-"),
  );
}

/** What is wrong with a link from a file, if anything. */
function broken(from: string, target: string): string | undefined {
  let link = target;
  if (link.startsWith(SITE)) {
    const id = link.slice(SITE.length).replace(/^#/, "");
    return id === "" || id.startsWith("ask=") || pages.includes(`id="${id}"`)
      ? undefined
      : `${from}: the page has no #${id}`;
  }
  if (link.startsWith(`${REPO}#`)) link = `README.md${link.slice(REPO.length)}`;
  else if (link.startsWith(`${REPO}/blob/main/`)) link = link.slice(`${REPO}/blob/main/`.length);
  else if (/^[a-z]+:/.test(link)) return undefined;
  else link = link.startsWith("#") ? from + link : join(dirname(from), link);
  const [path, heading] = link.split("#") as [string, string?];
  if (!existsSync(join(root, path))) return `${from}: ${path} doesn't exist`;
  return heading === undefined || headings(path).includes(heading)
    ? undefined
    : `${from}: ${path} has no heading #${heading}`;
}

describe("links", () => {
  it.each(documents)("%s leads somewhere with every link", (path) => {
    const text = read(path)
      .replace(/^```[\s\S]*?^```/gm, "")
      .replace(/`[^`\n]*`/g, "");
    const targets = [...text.matchAll(/\]\(([^)\s]+)\)|<img src="([^"]+)"/g)].map(
      (m) => (m[1] ?? m[2])!,
    );
    expect(targets.map((t) => broken(path, t)).filter(Boolean)).toEqual([]);
  });

  it("from the site into the repo lead somewhere", () => {
    const targets = [...pages.matchAll(/\$\{REPO_URL\}([#/][^`$]+)`/g)].map((m) => REPO + m[1]!);
    expect(targets.length).toBeGreaterThan(5);
    expect(targets.map((t) => broken("README.md", t)).filter(Boolean)).toEqual([]);
  });

  it("are checked", () => {
    expect(broken("README.md", "docs/NOPE.md")).toMatch(/doesn't exist/);
    expect(broken("docs/DEMO.md", "../README.md#no-such-heading")).toMatch(/no heading/);
    expect(broken("README.md", `${SITE}#no-such-part`)).toMatch(/the page has no/);
  });
});
