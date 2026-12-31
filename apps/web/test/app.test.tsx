/** The frame of the two pages: what the clock renders again, and what is left when a part fails. */
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App";
import { More } from "../src/More";
import { deploymentOf } from "./builders";

/** Stands in for every part of the pages: counts its renders, and fails where a test wants that. */
const parts = vi.hoisted(() => {
  const renders: Record<string, number> = {};
  const broken = new Set<string>();
  const part = (name: string) => ({
    [name]: () => {
      renders[name] = (renders[name] ?? 0) + 1;
      if (broken.has(name)) throw new Error(`${name} is broken`);
      return <p data-testid={name} />;
    },
  });
  return { renders, broken, part };
});
vi.mock("../src/components/Hero", () => parts.part("Hero"));
vi.mock("../src/components/Keys", () => parts.part("Keys"));
vi.mock("../src/components/Storms", () => parts.part("Storms"));
vi.mock("../src/components/ParisBet", () => parts.part("ParisBet"));
vi.mock("../src/components/TryIt", () => parts.part("TryIt"));
vi.mock("../src/components/Often", () => parts.part("Often"));
vi.mock("../src/components/Cases", () => parts.part("Cases"));
vi.mock("../src/components/Bets", () => parts.part("Bets"));
vi.mock("../src/components/Notes", () => parts.part("Notes"));
vi.mock("../src/components/Timeline", () => parts.part("Timeline"));
vi.mock("../src/components/Attack", () => parts.part("Attack"));
vi.mock("../src/components/Build", () => parts.part("Build"));
vi.mock("../src/components/Markets", () => parts.part("Markets"));
vi.mock("../src/components/Outside", () => parts.part("Outside"));
vi.mock("../src/components/Feed", () => parts.part("Feed"));
vi.mock("../src/components/Payrolls", () => parts.part("Payrolls"));
vi.mock("../src/components/OnChain", () => parts.part("OnChain"));
vi.mock("../src/components/Limits", () => parts.part("Limits"));
vi.mock("../src/components/Evidence", () => parts.part("Evidence"));
vi.mock("../src/components/Rules", () => parts.part("Rules"));
vi.mock("../src/components/Revision", () => parts.part("Revision"));
vi.mock("../src/components/Pensions", () => parts.part("Pensions"));
vi.mock("../src/components/Tests", () => parts.part("Tests"));

const RECORDS = ["Tests", "Limits", "OnChain"];
const STORIES = [
  "Evidence",
  "Markets",
  "Notes",
  "Payrolls",
  "Outside",
  "Feed",
  "Rules",
  "Revision",
  "Pensions",
];
const FIRST = ["Hero", "Often", "TryIt", "Bets", "Keys", "Cases", "Timeline", "Build", ...RECORDS];
const SECOND = ["Storms", "ParisBet", "Attack", ...STORIES];

const page = () => render(<App deployments={[deploymentOf()]} />);
const second = () => render(<More deployments={[deploymentOf()]} />);
const shown = () =>
  [...document.querySelectorAll<HTMLElement>("[data-testid]")].map((e) => e.dataset["testid"]);

beforeEach(() => {
  for (const name of Object.keys(parts.renders)) delete parts.renders[name];
  parts.broken.clear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the pages", () => {
  it("show their parts in this order", () => {
    page();
    expect(shown()).toEqual(FIRST);
    cleanup();
    second();
    expect(shown()).toEqual(SECOND);
  });
});

describe("the page's clock", () => {
  it.each([
    ["first", page, ["Bets", "Timeline"]],
    ["second", second, ["Markets", "Payrolls", "Outside"]],
  ] as const)(
    "renders only the parts that show the time again, on the %s page",
    (_name, show, timed) => {
      vi.useFakeTimers();
      show();
      const first = { ...parts.renders };
      act(() => {
        vi.advanceTimersByTime(5_000);
      });
      const again = Object.keys(first).filter((name) => parts.renders[name] !== first[name]);
      expect(again).toEqual(timed);
    },
  );
});

describe("a part that can't be rendered", () => {
  const sentence = "This part of the page couldn’t be shown.";

  it.each([
    ["Keys", "keys"],
    ["Timeline", "timeline"],
    ["Cases", "cases"],
    ["Build", "build"],
    ["OnChain", "records"],
    ["Storms", "aid"],
    ["ParisBet", "paris"],
    ["Bets", "bets"],
    ["Often", "often"],
    ["TryIt", "try"],
    ["Attack", "attack"],
    ["Markets", "stories"],
  ])("leaves the others standing, and links to it still lead there: %s", (name, id) => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    parts.broken.add(name);
    const all = SECOND.includes(name) ? SECOND : FIRST;
    if (all === SECOND) second();
    else page();
    expect(within(document.getElementById(id)!).getByRole("alert").textContent).toBe(sentence);
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    // All of the records are one part of the page, and so are all of the stories.
    const gone = id === "records" ? RECORDS : id === "stories" ? STORIES : [name];
    expect(shown()).toEqual(all.filter((other) => !gone.includes(other)));
    expect(document.body.textContent).not.toContain("is broken");
    expect(logged.mock.calls.flat().map(String).join()).toContain(`${name} is broken`);
  });

  it("offers to load the page again", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const reload = vi.fn();
    vi.stubGlobal("location", { ...window.location, reload });
    parts.broken.add("Hero");
    page();
    expect(screen.getByRole("alert").textContent).toBe(sentence);
    fireEvent.click(screen.getByRole("button", { name: "Reload the page" }));
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
