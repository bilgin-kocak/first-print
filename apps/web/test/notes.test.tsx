import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Notes } from "../src/components/Notes";
import type { NoteRecord, SwapRecord } from "../src/data";
import { closingSwap, deposit, paidNotes } from "../src/notes";
import { deploymentOf } from "./builders";

const chain = vi.hoisted(() => ({
  readCoupon: vi.fn<(d: unknown, id: string) => Promise<number>>(),
}));
vi.mock("../src/chain", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  ...chain,
}));

const base = {
  series: "US_REAL_GDP_SAAR",
  period: 20263,
  base_bps: 100,
  cap_bps: 1000,
  principal: "10000000000",
  fallback_at: 1,
};
const notes: NoteRecord[] = [
  {
    ...base,
    name: "first-print",
    id: "CFIRST",
    policy: "FirstPrint",
    issue_tx: "1".repeat(64),
    pay: {
      answer: { label: "ADV", value: "34" },
      coupon_bps: 440,
      amount: "440000000",
      tx: "a".repeat(64),
    },
  },
  {
    ...base,
    name: "second-estimate",
    id: "CSECOND",
    policy: "Label(SECOND)",
    issue_tx: "2".repeat(64),
    pay: {
      answer: { label: "SECOND", value: "43" },
      coupon_bps: 530,
      amount: "530000000",
      tx: "b".repeat(64),
    },
  },
];
const deployment = deploymentOf({ notes });

const swap: SwapRecord = {
  name: "first-to-second",
  id: 0,
  series: "US_REAL_GDP_SAAR",
  period: 20263,
  from: "FirstPrint",
  to: "Label(SECOND)",
  long: "holder",
  short: "issuer",
  notional: "10000000000",
  cap_bps: 500,
  fallback_at: 1,
  open_tx: "3".repeat(64),
  settle: {
    from: { label: "ADV", value: "34" },
    to: { label: "SECOND", value: "43" },
    revision_bps: 90,
    amount: "90000000",
    tx: "c".repeat(64),
  },
};

beforeEach(() => {
  chain.readCoupon.mockImplementation(async (_d, id) => (id === "CFIRST" ? 440 : 530));
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("closingSwap", () => {
  const paid = paidNotes(deployment);
  const from = (swaps: SwapRecord[] | undefined, of = paid) =>
    closingSwap({ ...deployment, swaps }, of);

  it("finds the swap that paid the difference between the two notes", () => {
    expect(from([{ ...swap, period: 20262 }, swap])).toMatchObject({
      name: "first-to-second",
      between: [{ id: "CFIRST" }, { id: "CSECOND" }],
    });
    expect(deposit(swap)).toBe(500_000_000n);
  });

  it("finds none that is open, runs the other way, pays another amount or has only one note", () => {
    const { settle, ...open } = swap;
    for (const other of [
      open,
      { ...swap, from: swap.to, to: swap.from },
      { ...swap, settle: { ...settle!, amount: "90000001" } },
    ])
      expect(from([other])).toBeUndefined();
    expect(from(undefined)).toBeUndefined();
    expect(from([swap], paid.slice(0, 1))).toBeUndefined();
    expect(paidNotes(undefined)).toEqual([]);
  });
});

describe("Notes", () => {
  it("reads both coupons from their contracts and applies them to the note size", async () => {
    render(<Notes deployments={[deployment]} />);
    const first = screen.getByRole("group", { name: "Note on the first print" });
    const second = screen.getByRole("group", { name: "Note on the second estimate" });
    // Nothing has been read yet.
    expect(
      screen.getByText(/^These are the rates the demo run recorded\. The dollar amounts/),
    ).toBeTruthy();
    await screen.findByText(/The rates are read from the two contracts on testnet/);
    expect(chain.readCoupon.mock.calls.map((c) => c[1])).toEqual(["CFIRST", "CSECOND"]);
    expect(within(first).getByText("= 1.00% + 3.4%")).toBeTruthy();
    // The total belongs to the whole bar, so it doesn't stand in the part that only the growth
    // pays.
    expect(within(first).getByText("$44,000").closest(".coupon-bar")).toBeNull();
    expect([...first.querySelectorAll(".coupon-bar > span")].map((s) => s.textContent)).toEqual([
      "1.00% fixed",
      "3.4% growth",
    ]);
    expect(within(second).getByText("$53,000")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe(
      "The choice of estimate alone moves the coupon by $9,000.",
    );
    expect(
      within(second)
        .getByText("Paid 53 XLM on a 1,000 XLM note")
        .closest("a")
        ?.getAttribute("href"),
    ).toBe(`https://stellar.expert/explorer/testnet/tx/${"b".repeat(64)}`);

    fireEvent.click(screen.getByRole("button", { name: "$10,000,000" }));
    expect(within(first).getByText("$440,000")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain("$90,000");
  });

  it("keeps the recorded rates and says so when the network can't be read", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    chain.readCoupon.mockRejectedValue(new Error("rpc down"));
    render(<Notes deployments={[deployment]} />);
    await screen.findByText(
      /These are the rates the demo run recorded\. The two contracts couldn’t be read just now\./,
    );
    expect(screen.queryByText(/rpc down/)).toBeNull();
    expect(screen.getByText("$44,000")).toBeTruthy();
    expect(screen.getByText("$53,000")).toBeTruthy();
  });

  it("puts the swap where the first coupon falls short", async () => {
    render(
      <Notes
        deployments={[
          deploymentOf({
            notes,
            contracts: { swap: { id: "CSWAP", deploy_tx: "d" } },
            swaps: [swap],
          }),
        ]}
      />,
    );
    await screen.findByText(/The rates are read from the two contracts on testnet/);
    const first = screen.getByRole("group", { name: "Note on the first print" });
    expect(within(first).getByText("+$9,000").parentElement?.textContent).toBe(
      "+$9,000 with a swap",
    );
    // The settlement moves the deposits too, so the page says what the explorer shows for it.
    const said = screen.getByText(/a swap from the first print to the second estimate/).textContent;
    expect(said).toContain(
      "Each paid in 50 XLM, the most it could lose, and the holder got 59 back.",
    );
    // The sum, with the transaction that paid each figure right under it.
    const sum = screen.getByRole("link", { name: "First note" }).closest("p")!;
    expect(sum.textContent).toBe("44 First note + 9 Swap = 53 XLM Second note");
    expect(
      within(sum)
        .getAllByRole("link")
        .map((a) => a.getAttribute("href")),
    ).toEqual(
      ["a", "c", "b"].map((c) => `https://stellar.expert/explorer/testnet/tx/${c.repeat(64)}`),
    );
    expect(screen.getByRole("link", { name: "Swap contract" }).getAttribute("href")).toMatch(
      /testnet\/contract\/CSWAP$/,
    );
  });

  it("claims nothing for a swap that is still open or doesn't close the gap", async () => {
    const { settle, ...open } = swap;
    for (const other of [
      open,
      { ...swap, settle: { ...settle!, amount: "80000000" } },
      { ...swap, to: "Label(THIRD)" },
    ]) {
      render(<Notes deployments={[{ ...deployment, swaps: [other] }]} />);
      await screen.findByText(/The rates are read from the two contracts on testnet/);
      expect(screen.getByText("$9,000 less")).toBeTruthy();
      expect(screen.queryByText(/A swap pays/)).toBeNull();
      cleanup();
    }
  });

  it("isn't shown before a note has paid", () => {
    const unpaid = notes.map(({ pay: _pay, ...n }) => n);
    const { container } = render(<Notes deployments={[{ ...deployment, notes: unpaid }]} />);
    expect(container.innerHTML).toBe("");
  });
});
