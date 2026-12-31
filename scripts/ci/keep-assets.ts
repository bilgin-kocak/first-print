/**
 * Keeps the files of earlier builds on the site for a day, beside those of the new one:
 *
 *   tsx scripts/ci/keep-assets.ts apps/web/dist https://bilgin-kocak.github.io/first-print/
 *
 * A build gives every script a new name. A browser can still hold the page from before, for ten
 * minutes or in a tab that stays open, and that page asks for the old names. Without them it would
 * stay blank.
 */
import { readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { curl } from "../sources";

/** The site's own list of what is in its `assets/`. */
export const LIST = "files.json";
const KEPT_FOR_MS = 86_400_000;

/** By file name: since when no page of the newest build uses it, or null if one does. */
type Files = Record<string, string | null>;

/**
 * Puts what the site still serves into the new build. `get` downloads a path of the site. A file
 * that it can't get is left out, because the new build works without it.
 */
export function keepAssets(dist: string, get: (path: string) => Buffer, now: Date): string[] {
  const assets = join(dist, "assets");
  const files: Files = Object.fromEntries(readdirSync(assets).map((name) => [name, null]));
  let before: Files = {};
  try {
    before = JSON.parse(get(`assets/${LIST}`).toString("utf8")) as Files;
  } catch {
    console.log("The site has no list of its files yet.");
  }
  const kept: string[] = [];
  for (const [name, since] of Object.entries(before)) {
    const unused = since ?? now.toISOString();
    const old = !(Date.parse(unused) > now.getTime() - KEPT_FOR_MS);
    if (name in files || old || !/^[\w-]+\.\w+$/.test(name)) continue;
    try {
      writeFileSync(join(assets, name), get(`assets/${name}`));
    } catch {
      console.log(`The site doesn't serve ${name} any more.`);
      continue;
    }
    files[name] = unused;
    kept.push(name);
  }
  writeFileSync(join(assets, LIST), `${JSON.stringify(files, null, 2)}\n`);
  return kept;
}

const [, self, dist, site] = process.argv;
if (self && import.meta.url === pathToFileURL(self).href) {
  if (!dist || !site) throw new Error("usage: keep-assets.ts <built site> <address of the site>");
  const base = site.endsWith("/") ? site : `${site}/`;
  const kept = keepAssets(dist, (path) => curl(base + path), new Date());
  console.log(
    `${kept.length} file(s) of earlier builds kept${kept.map((k) => `\n  ${k}`).join("")}`,
  );
}
