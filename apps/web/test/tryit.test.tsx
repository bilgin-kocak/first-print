import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Policy, Resolution } from "@first-print/bindings/oracle";
import { Evidence } from "../src/components/Evidence";
import { Hero } from "../src/components/Hero";
import { TryIt } from "../src/components/TryIt";
import { DEPLOYMENTS } from "../src/data";
import { askablePeriods, endOfDay, headline, holds, knownValues, verdict } from "../src/question";

const chain = vi.hoisted(() => ({
  readResolution: vi.fn<(d: unknown, series: string, period: number, policy: Policy) => Promise<Resolution>>(),
}));
vi.mock("../src/chain", async (importOriginal) => ({ ...(await importOriginal<object>()), ...chain }));

const live = DEPLOYMENTS.find((d) => d.kind === "live")!;
const ready = (value: bigint, label: string): Resolution => ({ tag: "Ready", values: [value, label, 1793277000n] });
const PENDING: Resolution = { tag: "Pending", values: undefined };

const rule = (name: string) => screen.getByRole("radio", { name: new RegExp(`^${name}`) });

beforeEach(() => {
  chain.readResolution.mockReset();
  chain.readResolution.mockImplementation(async (_d, _s, period, policy) => {
    if (policy.tag !== "Label") return period === 20263 ? ready(34n, "ADV") : ready(20n, "ADV");
    if (policy.values[0] === "SECOND") return period === 20263 ? ready(43n, "SECOND") : ready(16n, "SECOND");
    return period === 20263 ? PENDING : ready(21n, "THIRD");
  });
});
afterEach(cleanup);

describe("question", () => {
  it("compares like the market contract, at the boundary too", () => {
    expect(holds(40n, "Gt", 40n)).toBe(false);
    expect(holds(40n, "Gte", 40n)).toBe(true);
    expect(holds(-3n, "Gt", 0n)).toBe(false);
  });

  it("never turns a missing answer into YES or NO", () => {
    expect(verdict(PENDING, "Gt", 0n)).toBe("WAIT");
    expect(verdict({ tag: "Unavailable", values: undefined }, "Gt", 0n)).toBe("VOID");
    expect(verdict(ready(43n, "SECOND"), "Gt", 40n)).toBe("YES");
  });

  it("includes the whole chosen day in an as-of date", () => {
    expect(endOfDay("2026-11-25")).toBe(1795651199n);
  });

  it("reads quarters and values from the deployment, never from the page", () => {
    expect(askablePeriods(live)[0]).toBe(20263);
    expect(knownValues(live, 20261).map((k) => k.value)).toEqual([20, 16, 21]);
    expect(knownValues({ ...live, vintages: [] }, 20261)).toEqual([]);
  });
});

describe("Hero", () => {
  it("opens with the two official answers and the transactions behind them", () => {
    render(<Hero deployments={DEPLOYMENTS} />);
    const fork = screen.getByRole("group", { name: "One question, two official answers" });
    expect(within(fork).getByText("3.4%").nextElementSibling?.textContent).toBe("NO");
    expect(within(fork).getByText("4.3%").nextElementSibling?.textContent).toBe("YES");
    const demo = DEPLOYMENTS.find((d) => d.kind === "demo")!;
    for (const side of headline()) expect(demo.markets.map((m) => m.settle?.tx)).toContain(side.settleTx);
  });

  it("shows one printing alone when the visitor picks its answer, and both again on a second click", () => {
    const { container } = render(<Hero deployments={DEPLOYMENTS} />);
    const number = container.querySelector(".plates")!;
    const second = screen.getByRole("button", { name: /^Second estimate/ });
    expect(number.getAttribute("data-alone")).toBeNull();
    fireEvent.click(second);
    expect(second.getAttribute("aria-pressed")).toBe("true");
    expect(number.getAttribute("data-alone")).toBe("second");
    fireEvent.click(second);
    expect(number.getAttribute("data-alone")).toBeNull();
  });

  it("claims no settlement when the build has no demo run", () => {
    render(<Hero deployments={[]} />);
    expect(screen.queryByText(/Market settled/)).toBeNull();
    expect(screen.getByText("4.3%")).toBeTruthy();
  });
});

describe("TryIt", () => {
  it("asks the oracle under four rules and shows the split", async () => {
    render(<TryIt deployment={live} />);
    await waitFor(() => expect(rule("First print").textContent).toContain("NO"));
    expect(rule("Second estimate").textContent).toContain("YES");
    expect(rule("Third estimate").textContent).toContain("WAIT");
    expect(screen.getByRole("status").textContent).toMatch(/opposite outcomes/);
    expect(chain.readResolution).toHaveBeenCalledTimes(4);
    expect(chain.readResolution).toHaveBeenCalledWith(live, "US_REAL_GDP_SAAR", 20263, { tag: "Label", values: ["SECOND"] });
    expect(screen.getByText(/resolve\(US_REAL_GDP_SAAR, 20263, FirstPrint\)/).textContent).toContain("Ready(34, ADV, 1793277000)");
  });

  it("recomputes the outcome when the threshold moves, without asking again", async () => {
    render(<TryIt deployment={live} />);
    await waitFor(() => expect(rule("First print").textContent).toContain("NO"));
    fireEvent.change(screen.getByRole("slider", { name: "Threshold" }), { target: { value: "33" } });
    expect(rule("First print").textContent).toContain("YES");
    expect(screen.getByTestId("question").textContent).toBe("Was Q3 2026 real GDP growth above 3.3%?");
    expect(screen.getByRole("status").textContent).toMatch(/same outcome at this threshold/);
    expect(chain.readResolution).toHaveBeenCalledTimes(4);
  });

  it("loads the Q1 2026 example, which flips twice", async () => {
    render(<TryIt deployment={live} />);
    fireEvent.click(screen.getByRole("button", { name: "Q1 2026 at least 2.0%" }));
    await waitFor(() => expect(rule("Third estimate").textContent).toContain("YES"));
    expect(rule("First print").textContent).toContain("YES");
    expect(rule("Second estimate").textContent).toContain("NO");
  });

  it("asks again when the as-of date changes", async () => {
    render(<TryIt deployment={live} />);
    fireEvent.click(rule("As of a date"));
    fireEvent.change(screen.getByLabelText(/As of the end of/), { target: { value: "2026-12-01" } });
    await waitFor(() =>
      expect(chain.readResolution).toHaveBeenCalledWith(live, "US_REAL_GDP_SAAR", 20263, { tag: "AsOf", values: [endOfDay("2026-12-01")] }),
    );
  });

  it("shows a failed read as a failure, not as an answer", async () => {
    chain.readResolution.mockRejectedValue(new Error("rpc down"));
    render(<TryIt deployment={live} />);
    await waitFor(() => expect(rule("First print").textContent).toContain("Oracle read failed"));
    expect(rule("First print").textContent).not.toMatch(/YES|NO\b/);
    expect(screen.getByText(/rpc down/)).toBeTruthy();
    expect(screen.getByRole("status").textContent).toMatch(/couldn’t be read/);
  });

  it("says so when the build has no oracle", () => {
    render(<TryIt />);
    expect(screen.getByText("No oracle in this build.")).toBeTruthy();
  });
});

describe("Evidence", () => {
  it("quotes both venues with links to their records", () => {
    render(<Evidence />);
    const kalshi = screen.getByRole("article", { name: "Kalshi" });
    expect(within(kalshi).getByText("Settled NO")).toBeTruthy();
    expect(within(kalshi).getByText(/Kalshi API record/).getAttribute("href")).toContain("KXGDP-26OCT30-T4.0");
    expect(within(kalshi).getByText(/BEA revised the figure to 4\.3% on Nov 25, 2026/)).toBeTruthy();
    expect(within(screen.getByRole("article", { name: "Polymarket" })).getByText(/If the advance estimate is not released/)).toBeTruthy();
  });

  it("shows both readings of the bond clause, each linked to its paragraph in the judgment", () => {
    render(<Evidence />);
    const card = within(screen.getByRole("article", { name: "Argentina’s GDP-linked bonds" }));
    expect(card.getByRole("heading").textContent).toContain("2.93%");
    const side = (name: RegExp) => card.getByText(name).closest(".side") as HTMLElement;
    const argentina = side(/^Argentina’s reading/);
    expect(argentina.textContent).toMatch(/3\.22%NONothing owed/);
    expect(within(argentina).getByRole("link").getAttribute("href")).toMatch(/ewca\/civ\/2024\/641#para_43$/);
    const courts = side(/^The courts’ reading/);
    expect(courts.textContent).toMatch(/1\.26%YESAbout €1\.33 billion, plus interest/);
    expect(within(courts).getByRole("link").getAttribute("href")).toMatch(/ewhc\/comm\/2023\/711#para_252$/);
    expect(card.getByRole("link", { name: "[2023] EWHC 711 (Comm)" })).toBeTruthy();
  });
});
