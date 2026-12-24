import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Notes } from "../src/components/Notes";
import type { Deployment, NoteRecord } from "../src/data";

const chain = vi.hoisted(() => ({
  readNote: vi.fn<(d: unknown, id: string) => Promise<{ couponBps: bigint; paid?: bigint }>>(),
}));
vi.mock("../src/chain", async (importOriginal) => ({ ...(await importOriginal<object>()), ...chain }));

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
    pay: { answer: { label: "ADV", value: "34" }, coupon_bps: 440, amount: "440000000", tx: "a".repeat(64) },
  },
  {
    ...base,
    name: "second-estimate",
    id: "CSECOND",
    policy: "Label(SECOND)",
    issue_tx: "2".repeat(64),
    pay: { answer: { label: "SECOND", value: "43" }, coupon_bps: 530, amount: "530000000", tx: "b".repeat(64) },
  },
];
const deployment: Deployment = {
  file: "testnet.json",
  kind: "demo",
  network: "testnet",
  network_passphrase: "Test SDF Network ; September 2015",
  rpc_url: "https://rpc.test",
  created_at: "2026-12-24T14:51:00Z",
  updated_at: "2026-12-24T14:57:00Z",
  accounts: {},
  vintages: [],
  markets: [],
  notes,
};

beforeEach(() => {
  chain.readNote.mockImplementation(async (_d, id) => ({ couponBps: id === "CFIRST" ? 440n : 530n, paid: 1n }));
});

afterEach(cleanup);

describe("Notes", () => {
  it("reads both coupons from their contracts and applies them to the note size", async () => {
    render(<Notes deployments={[deployment]} />);
    const first = screen.getByRole("group", { name: "Note on FirstPrint" });
    const second = screen.getByRole("group", { name: "Note on Label(SECOND)" });
    await screen.findByText(/The rates are read from the two contracts on testnet/);
    expect(chain.readNote.mock.calls.map((c) => c[1])).toEqual(["CFIRST", "CSECOND"]);
    expect(within(first).getByText("$44,000")).toBeTruthy();
    expect(within(first).getByText("= 1.00% + 3.4%")).toBeTruthy();
    expect(within(second).getByText("$53,000")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("The choice of estimate alone moves the coupon by $9,000.");
    expect(within(second).getByText("Paid 53 XLM on a 1,000 XLM note").closest("a")?.getAttribute("href")).toBe(
      `https://stellar.expert/explorer/testnet/tx/${"b".repeat(64)}`,
    );

    fireEvent.click(screen.getByRole("radio", { name: "$10,000,000" }));
    expect(within(first).getByText("$440,000")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain("$90,000");
  });

  it("keeps the recorded rates and says so when the network can't be read", async () => {
    chain.readNote.mockRejectedValue(new Error("rpc down"));
    render(<Notes deployments={[deployment]} />);
    await screen.findByText(/couldn’t be read just now \(rpc down\).*rates the demo run recorded/);
    expect(screen.getByText("$44,000")).toBeTruthy();
    expect(screen.getByText("$53,000")).toBeTruthy();
  });

  it("isn't shown before a note has paid", () => {
    const unpaid = notes.map(({ pay: _pay, ...n }) => n);
    const { container } = render(<Notes deployments={[{ ...deployment, notes: unpaid }]} />);
    expect(container.innerHTML).toBe("");
  });
});
