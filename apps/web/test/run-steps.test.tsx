/** What stands under a demo's button, and what the page shows of a run that has just begun. */
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ReadBack, RunStatus, SLOW_MS, follow } from "../src/components/RunSteps";
import { useReveal } from "../src/components/ui";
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

describe("a step that takes long", () => {
  const show = (r: Steps<Id>) => (
    <RunStatus run={r} titles={titles} result={undefined}>
      Nothing sent yet
    </RunStatus>
  );
  const said = () => screen.getByRole("status").textContent;

  it("is explained while it lasts, and the next one starts afresh", () => {
    vi.useFakeTimers();
    try {
      const view = render(show(run(["doing", "todo"])));
      act(() => void vi.advanceTimersByTime(SLOW_MS - 1));
      expect(said()).not.toContain("slow");
      act(() => void vi.advanceTimersByTime(1));
      expect(said()).toContain("Testnet is slow right now. It keeps trying, so stay on this page.");
      view.rerender(show(run(["done", "doing"])));
      expect(said()).not.toContain("slow");
      act(() => void vi.advanceTimersByTime(SLOW_MS));
      expect(said()).toContain("slow");
      view.rerender(show(run(["done", "failed"], "no answer")));
      expect(said()).not.toContain("slow");
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("ReadBack", () => {
  const names: Array<[string, string]> = [["the bettor", "GBETTOR"]];
  const paid = (to: string, amount: string) => ({ from: "CAID", to, amount, asset: "XLM" });

  it("says who got how much, and calls an account that it doesn't know another one", async () => {
    const chain = {
      transfers: async () => [paid("GBETTOR", "100"), paid("GELSE", "0.5")],
    };
    const { container } = render(<ReadBack tx="t" chain={chain} names={names} />);
    await waitFor(() =>
      expect(container.textContent).toBe(
        "Stellar’s public server, Horizon, shows 100 XLM to the bettor and 0.5 XLM to another account. ",
      ),
    );
  });

  it("says nothing if Horizon doesn't answer or shows no payment", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const silent = { transfers: vi.fn(async () => Promise.reject(new Error("503"))) };
    const empty = { transfers: vi.fn(async () => []) };
    for (const chain of [silent, empty]) {
      const { container } = render(<ReadBack tx="t" chain={chain} names={names} />);
      await act(async () => {});
      expect(chain.transfers).toHaveBeenCalledWith("t");
      expect(container.textContent).toBe("");
    }
  });
});

describe("useReveal", () => {
  function Card({ ended }: { ended: boolean }) {
    return <div ref={useReveal<HTMLDivElement>(ended)} />;
  }
  const at = (top: number, bottom: number) =>
    vi
      .spyOn(Element.prototype, "getBoundingClientRect")
      .mockReturnValue({ top, bottom } as DOMRect);

  it("shows a card when it appears and again with its end, but not to somebody who has left", () => {
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView").mockClear();
    const view = render(<Card ended={false} />);
    expect(scroll).toHaveBeenCalledTimes(1);
    at(500, 900);
    view.rerender(<Card ended />);
    expect(scroll).toHaveBeenCalledTimes(2);
    at(-900, -500);
    view.rerender(<Card ended={false} />);
    scroll.mockClear();
    view.rerender(<Card ended />);
    expect(scroll).not.toHaveBeenCalled();
    vi.restoreAllMocks();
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
