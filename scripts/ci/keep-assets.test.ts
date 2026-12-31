import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LIST, keepAssets } from "./keep-assets";

let dir: string;
/** What the site serves now. */
let site: Map<string, string>;

const get = (path: string) => {
  const file = site.get(path);
  if (file === undefined) throw new Error(`404 ${path}`);
  return Buffer.from(file);
};
/** Builds the site with these files, publishes it, and says what is in it. */
function publish(files: string[], at: string) {
  const dist = mkdtempSync(join(dir, "dist-"));
  mkdirSync(join(dist, "assets"));
  for (const name of files) writeFileSync(join(dist, "assets", name), `the text of ${name}`);
  const kept = keepAssets(dist, get, new Date(at));
  const names = readdirSync(join(dist, "assets"));
  site = new Map(
    names.map((n) => [`assets/${n}`, readFileSync(join(dist, "assets", n), "utf8")] as const),
  );
  return kept;
}
const served = () => [...site.keys()].map((p) => p.slice("assets/".length)).sort();
const list = () => JSON.parse(site.get(`assets/${LIST}`)!) as Record<string, string | null>;

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  dir = mkdtempSync(join(tmpdir(), "keep-assets-"));
  site = new Map([["assets/index-old.js", "from before there was a list"]]);
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true });
});

describe("the files of earlier builds", () => {
  it("stay for a day, whatever is published meanwhile", () => {
    expect(publish(["index-1.js", "font.woff2"], "2026-12-31T10:00:00Z")).toEqual([]);
    expect(list()).toEqual({ "index-1.js": null, "font.woff2": null });

    expect(publish(["index-2.js", "font.woff2"], "2026-12-31T12:00:00Z")).toEqual(["index-1.js"]);
    expect(site.get("assets/index-1.js")).toBe("the text of index-1.js");
    expect(list()).toEqual({
      "index-1.js": "2026-12-31T12:00:00.000Z",
      "index-2.js": null,
      "font.woff2": null,
    });

    publish(["index-3.js", "font.woff2"], "2027-01-01T11:59:00Z");
    expect(served()).toEqual([LIST, "font.woff2", "index-1.js", "index-2.js", "index-3.js"]);
    expect(list()["index-1.js"]).toBe("2026-12-31T12:00:00.000Z");

    publish(["index-4.js", "font.woff2"], "2027-01-01T12:00:00Z");
    expect(served()).toEqual([LIST, "font.woff2", "index-2.js", "index-3.js", "index-4.js"]);
  });

  it("are left out if the site doesn't serve them, or if their name is no file name", () => {
    site = new Map([
      [
        `assets/${LIST}`,
        JSON.stringify({ "gone.js": null, "../../x.js": null, "there.js": null, "odd.js": "soon" }),
      ],
      ["assets/there.js", "still here"],
      ["assets/../../x.js", "not one of ours"],
      ["assets/odd.js", "nobody knows since when"],
    ]);
    expect(publish(["index-5.js"], "2027-01-01T12:00:00Z")).toEqual(["there.js"]);
    expect(served()).toEqual([LIST, "index-5.js", "there.js"]);
  });

  it("come back into use with the build that has them again", () => {
    publish(["index-1.js"], "2026-12-31T10:00:00Z");
    publish(["index-2.js"], "2026-12-31T11:00:00Z");
    expect(publish(["index-1.js"], "2026-12-31T12:00:00Z")).toEqual(["index-2.js"]);
    expect(list()["index-1.js"]).toBeNull();
  });
});
