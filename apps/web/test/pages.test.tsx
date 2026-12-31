/** Both pages as they are published: every link between their parts leads somewhere. */
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { App } from "../src/App";
import { More } from "../src/More";
import { DEPLOYMENTS } from "../src/data";
import { MOVED, askedIn } from "../src/links";
import { mockFetch } from "./helpers";

beforeEach(() => {
  mockFetch();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** The names of a page's parts, and what its links have as their address. */
function read(page: React.ReactElement) {
  const { container } = render(page);
  const all = (selector: string, name: string) =>
    [...container.querySelectorAll(selector)].map((e) => e.getAttribute(name)!);
  const found = { ids: all("[id]", "id"), hrefs: all("a[href]", "href") };
  cleanup();
  return found;
}

it("leads every link between the parts of the two pages to one that is there", () => {
  const main = read(<App deployments={DEPLOYMENTS} />);
  const more = read(<More deployments={DEPLOYMENTS} />);
  let followed = 0;
  for (const [own, hrefs] of [
    [main, main.hrefs],
    [more, more.hrefs],
  ] as const) {
    expect(new Set(own.ids).size).toBe(own.ids.length);
    for (const href of hrefs) {
      if (/^https:\/\//.test(href)) continue;
      const [, page, hash] = /^(more\.html|\.\/)?(#.*)?$/.exec(href) ?? [];
      const target = page === undefined ? own : page === "./" ? main : more;
      expect(page ?? hash, href).toBeTruthy();
      if (!hash) continue;
      const name = hash.slice(1);
      expect(target.ids, href).toContain(askedIn(hash) ? "try" : (MOVED[name] ?? name));
      followed++;
    }
  }
  expect(followed).toBeGreaterThan(30);
});
