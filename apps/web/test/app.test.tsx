/** The frame of the page: what is left of it when one part fails. */
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App";
import { deploymentOf } from "./builders";

/** Stands in for every part of the page, and fails where a test wants that. */
const parts = vi.hoisted(() => {
  const broken = new Set<string>();
  const part = (name: string) => ({
    [name]: () => {
      if (broken.has(name)) throw new Error(`${name} is broken`);
      return <p data-testid={name} />;
    },
  });
  return { broken, part };
});
vi.mock("../src/components/Hero", () => parts.part("Hero"));
vi.mock("../src/components/TryIt", () => parts.part("TryIt"));
vi.mock("../src/components/Often", () => parts.part("Often"));
vi.mock("../src/components/Cases", () => parts.part("Cases"));
vi.mock("../src/components/Next", () => parts.part("Next"));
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

const page = () => render(<App deployments={[deploymentOf()]} />);

beforeEach(() => parts.broken.clear());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("a part that can't be rendered", () => {
  const sentence = "This part of the page couldn’t be shown.";

  it.each([
    ["TryIt", "try"],
    ["Often", "often"],
    ["Cases", "cases"],
    ["Next", "next"],
    ["Notes", "note"],
    ["Timeline", "timeline"],
    ["Attack", "attack"],
    ["Build", "build"],
    ["Markets", "records"],
  ])("leaves the others standing, and links to it still lead there: %s", (name, id) => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    parts.broken.add(name);
    page();
    expect(within(document.getElementById(id)!).getByRole("alert").textContent).toBe(sentence);
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    // All of the records are one part of the page.
    const gone = id === "records" ? ["Markets", "Outside", "Feed", "Payrolls", "OnChain", "Limits"] : [name];
    for (const other of ["Hero", "TryIt", "Often", "Cases", "Next", "Notes", "Timeline", "Attack", "Build", "Markets", "Feed"]) {
      expect(screen.queryByTestId(other) === null, other).toBe(gone.includes(other));
    }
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
