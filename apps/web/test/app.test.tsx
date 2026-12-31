/** The frame of the page: what the clock renders again, and what is left when one part fails. */
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App";
import { deploymentOf } from "./builders";

/** Stands in for every part of the page: counts its renders, and fails where a test wants that. */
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

const RECORDS = [
  "Limits",
  "Markets",
  "OnChain",
  "Payrolls",
  "Notes",
  "Outside",
  "Feed",
  "Evidence",
  "Rules",
  "Revision",
  "Pensions",
];
const SECTIONS = ["Hero", "Timeline", "Often", "TryIt", "Attack", "Bets", "Cases", "Build"];

const page = () => render(<App deployments={[deploymentOf()]} />);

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

describe("the page", () => {
  it("shows its parts in this order", () => {
    page();
    const shown = [...document.querySelectorAll<HTMLElement>("[data-testid]")];
    expect(shown.map((e) => e.dataset["testid"])).toEqual([...SECTIONS, ...RECORDS]);
  });
});

describe("the page's clock", () => {
  it("renders the parts that show the time again, and leaves the long ones that don't", () => {
    vi.useFakeTimers();
    page();
    const first = { ...parts.renders };
    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    const again = Object.keys(first).filter((name) => parts.renders[name] !== first[name]);
    expect(again).toEqual(expect.arrayContaining(["Timeline", "Bets", "Markets", "Payrolls"]));
    for (const long of [
      "Hero",
      "Often",
      "Cases",
      "OnChain",
      "Notes",
      "Feed",
      "Evidence",
      "Rules",
      "Revision",
      "Pensions",
    ])
      expect(again).not.toContain(long);
  });
});

describe("a part that can't be rendered", () => {
  const sentence = "This part of the page couldn’t be shown.";

  it.each([
    ["Timeline", "timeline"],
    ["Often", "often"],
    ["TryIt", "try"],
    ["Attack", "attack"],
    ["Bets", "bets"],
    ["Cases", "cases"],
    ["Build", "build"],
    ["Markets", "records"],
  ])("leaves the others standing, and links to it still lead there: %s", (name, id) => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    parts.broken.add(name);
    page();
    expect(within(document.getElementById(id)!).getByRole("alert").textContent).toBe(sentence);
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    // All of the records are one part of the page.
    const gone = id === "records" ? RECORDS : [name];
    for (const other of [...SECTIONS, ...RECORDS])
      expect(screen.queryByTestId(other) === null, other).toBe(gone.includes(other));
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
