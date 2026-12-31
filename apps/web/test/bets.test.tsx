/** Every bet on the page in one place: the next US figures and New York's next days. */
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { betPairs, betting, opensWith } from "../src/bets";
import { Bets } from "../src/components/Bets";
import type { MarketRecord } from "../src/data";
import { noAccount } from "./helpers";
import { live } from "./live";
import { fakeChain } from "./market-contract";

/** The day begins in New York at 5:00 UTC. */
const BEGINS = Date.parse("2027-01-02T05:00:00Z") / 1000;
const day = (id: number, policy: string): MarketRecord => ({
  id,
  name: `nyc-high-2027-01-02-${id}`,
  question: "Will New York be warmer than 42°F on 2027-01-02?",
  series: "NYC_HIGH_TEMP_F",
  period: 20270102,
  policy,
  cmp: "Gt",
  threshold: "42",
  betting_closes_at: BEGINS,
  resolve_by: BEGINS + 3 * 86_400,
  create_tx: `t-create-${id}`,
  bets: [],
  claims: [],
});
const d = {
  ...live,
  markets: [...live.markets, day(39, "FirstPrint"), day(40, "Label(MORNING)")],
};
const pairs = betPairs(d);
const [jobs, growth, newYork] = pairs;
const BEFORE = BEGINS - 86_400;

const show = (now: number) =>
  render(<Bets deployment={d} now={BigInt(now)} chainFor={() => fakeChain().chain} />);
const options = () =>
  within(screen.getByRole("group", { name: "Bet on" }))
    .getAllByRole("button")
    .map((b) => `${b.textContent}${b.getAttribute("aria-pressed") === "true" ? " (chosen)" : ""}`);

beforeEach(() => {
  noAccount();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  window.location.hash = "";
  vi.restoreAllMocks();
});

describe("the pairs of markets", () => {
  it("are the US figures and then New York's days, by date", () => {
    expect(pairs.map((p) => [p.figure.series.id, p.period])).toEqual([
      ["US_PAYEMS_CHG", 202612],
      ["US_REAL_GDP_SAAR", 20264],
      ["NYC_HIGH_TEMP_F", 20270102],
    ]);
    expect(betPairs(undefined)).toEqual([]);
  });

  it("take bets as long as one of them does", () => {
    expect(betting(d, BigInt(BEFORE))).toBe("open");
    expect(betting(d, BigInt(growth!.closesAt - 1))).toBe("open");
    expect(betting(d, BigInt(growth!.closesAt))).toBe("closed");
  });

  it("open on the next US figure, and on New York's next day once no figure takes bets", () => {
    expect(opensWith(pairs, BEFORE, "")).toBe(jobs);
    expect(opensWith(pairs, jobs!.closesAt, "")).toBe(growth);
    const later = { ...newYork!, closesAt: growth!.closesAt + 86_400 };
    expect(opensWith([later, jobs!, growth!], growth!.closesAt, "")).toBe(later);
    // Nothing takes bets any more.
    expect(opensWith(pairs, growth!.closesAt, "")).toBe(growth);
    expect(opensWith([newYork!], BEGINS, "")).toBe(newYork);
    expect(opensWith([], BEFORE, "")).toBeUndefined();
  });

  it("open on what a link was made for", () => {
    for (const hash of ["#next", "#bets", "#account=S123"])
      expect(opensWith(pairs, BEFORE, hash), hash).toBe(jobs);
    for (const hash of ["#weather", "#account=S123/weather"])
      expect(opensWith(pairs, BEFORE, hash), hash).toBe(newYork);
    expect(opensWith(pairs, BEGINS, "#weather")).toBe(jobs);
    expect(opensWith([newYork!], BEFORE, "#next")).toBe(newYork);
  });
});

describe("the section", () => {
  it("offers all of them side by side, each with what to know before betting on it", () => {
    show(BEFORE);
    expect(options()).toEqual([
      "Jobs, Jan 8 (chosen)",
      "GDP growth, Jan 28",
      "New York’s high, Jan 2",
    ]);
    expect(screen.getByText("Did the US add more than 75,000 jobs in December 2026?")).toBeTruthy();
    expect(screen.getByText(/Winners share the pool/)).toBeTruthy();
    expect(screen.queryByText(/Come back the day after/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "New York’s high, Jan 2" }));
    expect(screen.getByText("Will New York be warmer than 42°F on 2027-01-02?")).toBeTruthy();
    expect(screen.getByText(/Come back the day after/)).toBeTruthy();
  });

  it("opens on New York's next day for a link to the weather", () => {
    window.location.hash = "#weather";
    show(BEFORE);
    expect(options()).toContain("New York’s high, Jan 2 (chosen)");
  });
});
