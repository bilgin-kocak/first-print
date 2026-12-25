import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { DOCUMENTS, relink, renderDocument, splice } from "./documents";
import { readInputs } from "./inputs";

const root = resolve(__dirname, "../..");
const inputs = readInputs(root);

describe("splice", () => {
  const before = "a\n<!-- BEGIN generated:x -->\nold\n<!-- END generated:x -->\nb\n";

  it("replaces only the block body and is idempotent", () => {
    const once = splice("a.md", before, { x: "new" });
    expect(once).toBe("a\n<!-- BEGIN generated:x -->\n\nnew\n\n<!-- END generated:x -->\nb\n");
    expect(splice("a.md", once, { x: "new" })).toBe(once);
  });

  it("refuses unknown and missing blocks", () => {
    expect(() => splice("a.md", before, {})).toThrow(
      "a.md has a generated:x block that nothing generates",
    );
    expect(() => splice("a.md", before, { x: "1", y: "2" })).toThrow(
      "a.md lacks generated blocks: y",
    );
  });
});

describe("relink", () => {
  it("reaches files named from the root from where the document is", () => {
    const text =
      "[a](docs/COSTS.md) [b](fixtures/x.json) [c](docs/EVIDENCE.md#rules) [d](#here) [e](https://bea.gov/a.pdf)";
    expect(relink("README.md", text)).toBe(text);
    expect(relink("docs/EVIDENCE.md", text)).toBe(
      "[a](COSTS.md) [b](../fixtures/x.json) [c](#rules) [d](#here) [e](https://bea.gov/a.pdf)",
    );
  });
});

describe.each(Object.keys(DOCUMENTS))("%s", (path) => {
  const text = readFileSync(resolve(root, path), "utf8");

  // Whether the committed tables are current is for `pnpm readme --check`: a demo run of your own
  // changes them.
  it("holds every block that is generated for it, and no other", () => {
    const once = renderDocument(path, text, inputs);
    expect(renderDocument(path, once, inputs)).toBe(once);
  });

  it("prints no hash or contract id that isn't in the inputs", () => {
    const source = JSON.stringify(inputs);
    const all = Object.values(DOCUMENTS[path]!(inputs)).join("\n");
    for (const h of all.match(/\b[0-9a-f]{64}\b/g) ?? []) expect(source).toContain(h);
    for (const id of all.match(/\bC[A-Z2-7]{55}\b/g) ?? []) expect(source).toContain(id);
    for (const short of all.match(/`([0-9a-f]{10})…`/g) ?? [])
      expect(source).toContain(short.slice(1, 11));
  });
});
