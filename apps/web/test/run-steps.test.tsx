/** What stands under a demo's button, and what the page shows of a run that has just begun. */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RunStatus, follow } from "../src/components/RunSteps";
import { newSteps, type Step, type Steps } from "../src/run";

afterEach(cleanup);

type Id = "fund" | "pay";
const titles = { fund: "Make an account", pay: "Pay" };
const run = (states: ReadonlyArray<Step<Id>["state"]>, error?: string): Steps<Id> => ({
  steps: newSteps<Id>(["fund", "pay"]).map((s, i) => ({ ...s, state: states[i]! })),
  error,
});
const says = (r?: Steps<Id>, result?: string) => {
  cleanup();
  render(
    <RunStatus run={r} titles={titles} result={result}>
      Nothing sent yet
    </RunStatus>,
  );
  return screen.getByRole("status").textContent.trim();
};

describe("RunStatus", () => {
  it("goes from the note to each step and to the result", () => {
    expect(says()).toBe("Nothing sent yet");
    expect(says(run(["doing", "todo"]))).toBe("Step 1 of 2: Make an account");
    expect(says(run(["done", "doing"]))).toBe("Step 2 of 2: Pay");
    expect(says(run(["done", "done"]), "Paid")).toBe("Paid");
  });

  it("says what stopped a run, and not that a step is still going on", () => {
    expect(says(run(["done", "failed"], "the contract answered Bad"))).toBe(
      "The run stopped: the contract answered Bad. Only test money was involved. You can start it again.",
    );
  });
});

describe("follow", () => {
  function moves(button: { bottom: number }, stage: { top: number }) {
    const [demo, b, s] = [0, 1, 2].map(() => document.createElement("div"));
    demo!.append(b!, s!);
    vi.spyOn(b!, "getBoundingClientRect").mockReturnValue(button as DOMRect);
    vi.spyOn(s!, "getBoundingClientRect").mockReturnValue(stage as DOMRect);
    const moved: Array<[string, unknown]> = [];
    for (const [name, e] of Object.entries({ demo: demo!, button: b!, stage: s! }))
      e.scrollIntoView = (to) => void moved.push([name, to]);
    follow(b!, s!);
    return moved;
  }

  it("shows the whole demo if the stage stands beside the button", () => {
    expect(moves({ bottom: 500 }, { top: 120 })).toEqual([["demo", { block: "nearest" }]]);
  });

  it("puts the button on top if the stage stands below it, as on a phone", () => {
    expect(moves({ bottom: 500 }, { top: 520 })).toEqual([["button", { block: "start" }]]);
    expect(() => follow(null, null)).not.toThrow();
  });
});
