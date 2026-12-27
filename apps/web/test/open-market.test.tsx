import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Market, OracleAnswer, Side, State, Terms } from "@first-print/bindings/market";
import { ContractCallError, TransactionFailedError } from "@first-print/chain/tx";
import type { Keypair } from "@stellar/stellar-sdk";
import { OpenMarket, resultText } from "../src/components/OpenMarket";
import { type Deployment } from "../src/data";
import { GDP_GROWTH, JOBS } from "../src/figures";
import type { MarketChain } from "../src/market-chain";
import * as om from "../src/open-market";
import { finished } from "../src/run";
import { live } from "./live";

const ask: om.MarketAsk = {
  figure: GDP_GROWTH,
  period: 20263,
  cmp: "Gt",
  threshold: 40n,
  policy: { tag: "Label", values: ["SECOND"] },
  rule: "Second estimate",
  side: "Yes",
};
const tag = <T extends string>(t: T) => ({ tag: t, values: undefined });
const ready = (value: bigint, label: string): OracleAnswer => ({
  tag: "Answered",
  values: [{ tag: "Ready", values: [value, label, 1n] }],
});
const PENDING: OracleAnswer = { tag: "Answered", values: [tag("Pending")] };

/** A market contract in memory, with a clock that moves only when the run sleeps. */
function fakeChain(answer: OracleAnswer, over: Partial<MarketChain> = {}) {
  const calls: string[] = [];
  let now = 1_000;
  let terms: Terms | undefined;
  let state: State = tag("Open");
  const bets = new Map<string, Side["tag"]>();
  const chain: MarketChain = {
    oracle: "CORACLE",
    token: "CTOKEN",
    ledgerTime: async () => Math.floor(now),
    fund: async (pk) => void calls.push(`fund ${pk[0]}`),
    create: async (_kp, t) => {
      terms = t;
      calls.push("create");
      return { id: 7n, tx: "t-create" };
    },
    bet: async (kp: Keypair, id, side, amount) => {
      calls.push(`bet ${id} ${side.tag} ${amount}`);
      bets.set(kp.publicKey(), side.tag);
      return `t-bet-${side.tag}`;
    },
    settle: async () => {
      if (now < Number(terms!.betting_closes_at)) throw new ContractCallError("settle", "NotReady");
      const r = answer.tag === "Answered" ? answer.values[0] : undefined;
      if (r?.tag === "Ready")
        state = { tag: "Resolved", values: [tag(r.values[0] > terms!.threshold ? "Yes" : "No")] };
      else if (now < Number(terms!.resolve_by)) throw new ContractCallError("settle", "NotReady");
      else state = tag("Void");
      calls.push(`settle at ${now}`);
      return "t-settle";
    },
    claim: async (kp) => {
      const side = bets.get(kp.publicKey())!;
      if (state.tag === "Resolved" && state.values[0].tag !== side)
        throw new ContractCallError("claim", "NothingToClaim");
      calls.push(`claim ${side}`);
      return { amount: state.tag === "Void" ? om.STAKE : 2n * om.STAKE, tx: `t-claim-${side}` };
    },
    market: async () =>
      ({ answer, state, terms: terms!, yes_pool: om.STAKE, no_pool: om.STAKE }) as Market,
    position: async () => ({ yes: 0n, no: 0n, claimed: false }),
    sleep: async (ms) => void (now += ms / 1000),
    ...over,
  };
  return { chain, calls, terms: () => terms! };
}

/** A chain on which the other side's bet fails in the first `times` markets. */
function slowChain(e: Error, times = 1) {
  const f = fakeChain(ready(43n, "SECOND"));
  const { bet, create, ledgerTime } = f.chain;
  /** The time each market takes bets, in seconds. */
  const opened: number[] = [];
  f.chain.create = async (kp, t) => {
    opened.push(Number(t.betting_closes_at) - (await ledgerTime()));
    return { ...(await create(kp, t)), id: BigInt(opened.length) };
  };
  f.chain.bet = async (kp, id, side, amount) => {
    if (side.tag === "No" && id <= times) throw e;
    return bet(kp, id, side, amount);
  };
  return { chain: f.chain, opened };
}

// The errors' own texts go to the console, not to the page.
beforeEach(() => void vi.spyOn(console, "warn").mockImplementation(() => {}));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("runMarket", () => {
  it("fixes the rule before any bet, settles after betting closes and pays the winner", async () => {
    const f = fakeChain(ready(43n, "SECOND"));
    const reports: om.Run[] = [];
    const run = await om.runMarket(f.chain, ask, (r) => reports.push(r));
    expect(run.error).toBeUndefined();
    expect(run.steps.map((s) => s.state)).toEqual(["done", "done", "done", "done", "done"]);
    expect(f.terms()).toMatchObject({
      series: "US_REAL_GDP_SAAR",
      period: 20263,
      threshold: 40n,
      scale: 1,
      policy: ask.policy,
      cmp: { tag: "Gt" },
    });
    expect(f.terms().question).toBe("Was Q3 2026 real GDP growth above 4.0%?");
    expect(f.calls.indexOf("create")).toBeLessThan(f.calls.findIndex((c) => c.startsWith("bet")));
    expect(f.calls.filter((c) => c.startsWith("bet")).sort()).toEqual([
      `bet 7 No ${om.STAKE}`,
      `bet 7 Yes ${om.STAKE}`,
    ]);
    const settledAt = Number(
      f.calls
        .find((c) => c.startsWith("settle"))!
        .split(" ")
        .at(-1),
    );
    expect(settledAt).toBeGreaterThanOrEqual(Number(f.terms().betting_closes_at));
    expect(f.calls.filter((c) => c.startsWith("claim"))).toEqual(["claim Yes"]);
    expect(run.paid).toEqual({ you: 2n * om.STAKE, other: 0n });
    expect(resultText(run)).toMatchObject({
      is: "YES",
      text: expect.stringMatching(
        /answered SECOND 4\.3%\. You won: you staked 100 XLM and the contract paid you 200\./,
      ),
    });
    expect(reports[0]!.steps[0]!.state).toBe("doing");
  });

  it("opens a jobs market on the jobs series, at its scale", async () => {
    const f = fakeChain(ready(-20n, "BENCH"));
    const policy = { tag: "Label" as const, values: ["BENCH"] as const };
    const run = await om.runMarket(
      f.chain,
      { ...ask, figure: JOBS, period: 202506, threshold: 0n, policy },
      () => {},
    );
    expect(f.terms()).toMatchObject({
      series: "US_PAYEMS_CHG",
      period: 202506,
      threshold: 0n,
      scale: 0,
      policy,
    });
    expect(f.terms().question).toBe("Was US job growth in June 2025 above 0?");
    expect(resultText(run)).toMatchObject({
      is: "NO",
      text: expect.stringMatching(/answered BENCH −20K\. You lost/),
    });
  });

  it("says so when the visitor picked the losing side", async () => {
    const run = await om.runMarket(fakeChain(ready(34n, "ADV")).chain, ask, () => {});
    expect(run.paid).toEqual({ you: 0n, other: 2n * om.STAKE });
    expect(resultText(run)).toMatchObject({
      is: "NO",
      text: expect.stringMatching(/You lost your 100 XLM: the contract paid the other side 200/),
    });
  });

  it("waits for the deadline and refunds both sides when the rule has no final value", async () => {
    const f = fakeChain(PENDING);
    const run = await om.runMarket(f.chain, ask, () => {});
    expect(
      Number(
        f.calls
          .find((c) => c.startsWith("settle"))!
          .split(" ")
          .at(-1),
      ),
    ).toBeGreaterThanOrEqual(Number(f.terms().resolve_by));
    expect(run.paid).toEqual({ you: om.STAKE, other: om.STAKE });
    expect(resultText(run)).toMatchObject({
      is: "VOID",
      text: expect.stringMatching(/nobody lost/),
    });
  });

  it("tries again when another visitor took the market number", async () => {
    let n = 0;
    const f = fakeChain(ready(43n, "SECOND"));
    const create = f.chain.create;
    f.chain.create = async (kp, t) => {
      if (++n < 3) throw new TransactionFailedError("create", `lost-${n}`, "FAILED");
      return create(kp, t);
    };
    const run = await om.runMarket(f.chain, ask, () => {});
    expect(run.error).toBeUndefined();
    expect(run.steps[1]!.txs.map((t) => [t.hash, t.lost ?? false])).toEqual([
      ["lost-1", true],
      ["lost-2", true],
      ["t-create", false],
    ]);
  });

  it("stops creating after a few losses, and at once on a contract error", async () => {
    let n = 0;
    const lost = await om.runMarket(
      fakeChain(PENDING, {
        create: async () =>
          Promise.reject(new TransactionFailedError("create", `h${++n}`, "FAILED")),
      }).chain,
      ask,
      () => {},
    );
    expect(n).toBe(5);
    expect(lost.error).toBe("the transaction failed on the ledger");
    expect(finished(lost)).toBe(true);
    const refused = await om.runMarket(
      fakeChain(PENDING, {
        create: async () => Promise.reject(new ContractCallError("create", "InvalidTerms")),
      }).chain,
      ask,
      () => {},
    );
    expect(refused.error).toBe("the contract answered InvalidTerms");
    expect(refused.steps.map((s) => s.state)).toEqual(["done", "failed", "todo", "todo", "todo"]);
    expect(resultText(refused)).toBeUndefined();
  });

  it("accepts that someone else settled first", async () => {
    const f = fakeChain(ready(43n, "SECOND"));
    const settle = f.chain.settle;
    f.chain.settle = async (kp, id) => {
      await settle(kp, id);
      throw new ContractCallError("settle", "AlreadySettled");
    };
    const run = await om.runMarket(f.chain, ask, () => {});
    expect(run.error).toBeUndefined();
    expect(run.steps[3]!.txs).toEqual([]);
    expect(run.paid?.you).toBe(2n * om.STAKE);
  });

  it("goes on when a node still answers from before our last transaction", async () => {
    const f = fakeChain(ready(43n, "SECOND"));
    const { bet, claim, market } = f.chain;
    let behind = { bet: 3, claim: 2, market: 2 };
    f.chain.bet = async (...args) => {
      if (behind.bet-- > 0) throw new ContractCallError("bet", "MarketNotFound");
      return bet(...args);
    };
    f.chain.claim = async (...args) => {
      if (behind.claim-- > 0) throw new ContractCallError("claim", "NotSettled");
      return claim(...args);
    };
    f.chain.market = async (id) => {
      const m = await market(id);
      return behind.market-- > 0 ? { ...m, state: tag("Open") } : m;
    };
    const run = await om.runMarket(f.chain, ask, () => {});
    expect(run.error).toBeUndefined();
    expect(run.paid).toEqual({ you: 2n * om.STAKE, other: 0n });
    expect(f.calls.filter((c) => c.startsWith("bet"))).toHaveLength(2);

    // But not for ever, if it never catches up.
    behind = { bet: 0, claim: 0, market: Infinity };
    const stuck = await om.runMarket(f.chain, ask, () => {});
    expect(stuck.steps[3]).toMatchObject({ state: "failed", txs: [{ hash: "t-settle" }] });
    expect(stuck.error).toBe("the network gave no clear answer");
  });

  it("doesn't take a refusal for a node that is behind", async () => {
    const f = fakeChain(PENDING, {
      bet: vi.fn(() => Promise.reject(new ContractCallError("bet", "BalanceError"))),
    });
    const run = await om.runMarket(f.chain, ask, () => {});
    expect(run.error).toBe("the contract answered BalanceError");
    expect(f.chain.bet).toHaveBeenCalledTimes(2);
    expect(f.calls.filter((c) => c === "create")).toHaveLength(1);
  });

  it("opens another market with twice the time when a bet came after the close", async () => {
    const { chain, opened } = slowChain(new TransactionFailedError("bet", "t-late", "FAILED"));
    const reports: om.Run[] = [];
    const run = await om.runMarket(chain, ask, (r) => reports.push(r));
    expect(run.error).toBeUndefined();
    expect(opened).toEqual([35, 70]);
    expect(run).toMatchObject({ late: 1n, marketId: 2n, paid: { you: 2n * om.STAKE, other: 0n } });
    expect(run.steps[1]!.txs.map((t) => t.label)).toEqual(["market #1", "market #2"]);
    // The bet that got in stays linked, with the market that it is in.
    expect(run.steps[2]!.txs.map((t) => t.label)).toEqual([
      "you: YES, market #1",
      "you: YES",
      "other account: NO",
    ]);
    // While the second market opens, the bets are to come.
    expect(reports.some((r) => r.late && r.steps[1]!.state === "doing")).toBe(true);
    expect(reports.find((r) => r.late)!.steps[2]!.state).toBe("todo");
  });

  it("does so once, and only for a bet that came too late", async () => {
    const closed = new ContractCallError("bet", "BettingClosed");
    const always = slowChain(closed, Infinity);
    const run = await om.runMarket(always.chain, ask, () => {});
    expect(always.opened).toEqual([35, 70]);
    expect(run.error).toBe("the contract answered BettingClosed");
    expect(run.steps.map((s) => s.state)).toEqual(["done", "done", "failed", "todo", "todo"]);

    const lost = slowChain(new TransactionFailedError("bet", "t-lost", "NOT_FOUND"));
    expect((await om.runMarket(lost.chain, ask, () => {})).error).toBeDefined();
    expect(lost.opened).toEqual([35]);
  });

  it("finds that its own settlement went through although the answer got lost", async () => {
    const f = fakeChain(ready(43n, "SECOND"));
    const settle = f.chain.settle;
    f.chain.settle = async (kp, id) => {
      const tx = await settle(kp, id);
      throw new TransactionFailedError("settle", tx, "NOT_FOUND");
    };
    const run = await om.runMarket(f.chain, ask, () => {});
    expect(run.error).toBeUndefined();
    expect(run.paid?.you).toBe(2n * om.STAKE);

    // One that never got through leaves the market open, and the run says so.
    const cut = fakeChain(ready(43n, "SECOND"), {
      settle: () => Promise.reject(new TypeError("Failed to fetch")),
    });
    const failed = await om.runMarket(cut.chain, ask, () => {});
    expect(failed.steps[3]!.state).toBe("failed");
    expect(failed.error).toBe("the network gave no clear answer");
  });

  it("gives up instead of waiting for ever", async () => {
    const f = fakeChain(PENDING, {
      settle: async () => Promise.reject(new ContractCallError("settle", "NotReady")),
    });
    const run = await om.runMarket(f.chain, ask, () => {});
    expect(run.error).toBe("the contract answered NotReady");
  });

  it("doesn't stop because the ledger's time couldn't be read once", async () => {
    const f = fakeChain(PENDING);
    const time = f.chain.ledgerTime;
    let n = 0;
    f.chain.ledgerTime = () => (++n % 2 === 0 ? Promise.reject(new Error("rpc down")) : time());
    const run = await om.runMarket(f.chain, ask, () => {});
    expect(run.error).toBeUndefined();
    expect(run.paid).toEqual({ you: om.STAKE, other: om.STAKE });
  });

  it("goes on when the network drops an answer, whether the call got through or not", async () => {
    for (const through of [false, true]) {
      const f = fakeChain(ready(43n, "SECOND"));
      const { create, bet, claim, settle, market, ledgerTime } = f.chain;
      const bets = new Map<string, bigint>();
      const claimed = new Set<string>();
      const dropped = new Set<string>();
      /** Loses the first answer of each call. */
      const drops = async <T,>(name: string, call: () => Promise<T>): Promise<T> => {
        if (dropped.has(name)) return call();
        dropped.add(name);
        if (through) await call();
        throw new TypeError("Failed to fetch");
      };
      f.chain.ledgerTime = () => drops("time", ledgerTime);
      f.chain.create = (...args) => drops("create", () => create(...args));
      f.chain.bet = (kp, id, side, amount) =>
        drops(`bet ${side.tag}`, async () => {
          bets.set(kp.publicKey(), amount);
          return bet(kp, id, side, amount);
        });
      f.chain.settle = (...args) => drops("settle", () => settle(...args));
      f.chain.market = (id) => drops("market", () => market(id));
      f.chain.claim = (kp, id) =>
        drops("claim", async () => {
          claimed.add(kp.publicKey());
          return claim(kp, id);
        });
      f.chain.position = async (_id, pk) => ({
        yes: bets.get(pk) ?? 0n,
        no: 0n,
        claimed: claimed.has(pk),
      });
      const run = await om.runMarket(f.chain, ask, () => {});
      expect(run.error).toBeUndefined();
      expect([...dropped].sort()).toEqual(
        ["bet No", "bet Yes", "claim", "create", "market", "settle", "time"].sort(),
      );
      expect(run.steps.map((s) => s.state)).toEqual(["done", "done", "done", "done", "done"]);
      // Nobody bets or collects twice.
      expect(f.calls.filter((c) => c.startsWith("bet"))).toHaveLength(2);
      expect(f.calls.filter((c) => c.startsWith("claim"))).toHaveLength(1);
      expect(run.paid).toEqual({ you: 2n * om.STAKE, other: 0n });
    }
  });

  it("doesn't bet again while nobody can tell whether the first bet landed", async () => {
    const f = fakeChain(PENDING, {
      bet: vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))),
      position: vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))),
    });
    const run = await om.runMarket(f.chain, ask, () => {});
    expect(run.error).toBe("the network gave no clear answer");
    expect(run.steps[2]!.state).toBe("failed");
    expect(f.chain.bet).toHaveBeenCalledTimes(2);
  });

  it("never reports a secret key", async () => {
    const seen: string[] = [];
    await om.runMarket(fakeChain(ready(43n, "SECOND")).chain, ask, (r) =>
      seen.push(JSON.stringify(r, (_k, v: unknown) => (typeof v === "bigint" ? String(v) : v))),
    );
    expect(seen.join()).toMatch(/G[A-Z2-7]{55}/);
    expect(seen.join()).not.toMatch(/S[A-Z2-7]{55}/);
  });
});

describe("OpenMarket", () => {
  it("runs the market the visitor described and shows every transaction", async () => {
    const f = fakeChain(ready(43n, "SECOND"));
    const { side: _side, ...open } = ask;
    render(<OpenMarket deployment={live} ask={open} expected="YES" chainFor={() => f.chain} />);
    fireEvent.click(screen.getByRole("button", { name: "NO" }));
    fireEvent.click(screen.getByRole("button", { name: "Open the market" }));
    const card = await screen.findByRole("article", { name: "your market 7" });
    await waitFor(() => expect(within(card).getByText("Settled YES")).toBeTruthy());
    expect(within(card).getByText(/You lost your 100 XLM/)).toBeTruthy();
    expect(within(card).getByText("settled").closest("a")?.getAttribute("href")).toBe(
      "https://stellar.expert/explorer/testnet/tx/t-settle",
    );
    expect(within(card).getByText("other account: YES")).toBeTruthy();
    expect(within(card).queryByText(/A try can fail/)).toBeNull();
    expect(screen.getByRole("button", { name: "Open another market" })).toBeTruthy();
  });

  it("says why it had to try twice", async () => {
    let n = 0;
    const f = fakeChain(ready(43n, "SECOND"));
    const create = f.chain.create;
    f.chain.create = async (kp, t) => {
      if (++n === 1) throw new TransactionFailedError("create", "lost-1", "FAILED");
      return create(kp, t);
    };
    render(<OpenMarket deployment={live} ask={ask} chainFor={() => f.chain} />);
    fireEvent.click(screen.getByRole("button", { name: "Open the market" }));
    const card = await screen.findByRole("article", { name: "your market 7" });
    expect(within(card).getByText("try 1 failed").closest("a")?.getAttribute("href")).toContain(
      "lost-1",
    );
    expect(
      within(card).getByText(
        "A try can fail when two visitors do this at the same moment, so it tries again.",
      ),
    ).toBeTruthy();
  });

  it("says why there is a second market", async () => {
    const { chain } = slowChain(new TransactionFailedError("bet", "t-late", "FAILED"));
    render(<OpenMarket deployment={live} ask={ask} chainFor={() => chain} />);
    fireEvent.click(screen.getByRole("button", { name: "Open the market" }));
    const card = await screen.findByRole("article", { name: "your market 2" });
    await waitFor(() => expect(within(card).getByText("Settled YES")).toBeTruthy());
    expect(within(card).getByText(/market #1 closed before both bets were in/)).toBeTruthy();
    expect(within(card).getByText("you: YES, market #1")).toBeTruthy();
  });

  it("keeps each run in its own card when a stopped one still reports something", async () => {
    let late: (tx: string) => void = () => {};
    const stopped = fakeChain(PENDING, {
      create: async () => ({ id: 6n, tx: "t-create-6" }),
      bet: (_kp, _id, side) =>
        side.tag === "Yes"
          ? Promise.reject(new Error("socket closed"))
          : new Promise((r) => (late = r)),
    });
    const next = fakeChain(PENDING, { create: () => new Promise(() => {}) });
    const chains = [stopped.chain, next.chain];
    render(<OpenMarket deployment={live} ask={ask} chainFor={() => chains.shift()!} />);
    fireEvent.click(screen.getByRole("button", { name: "Open the market" }));
    await screen.findByText(/The run stopped: the network gave no clear answer\./);
    expect(screen.queryByText(/socket closed/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Open another market" }));
    await screen.findByRole("article", { name: "new market" });
    late("t-late-bet");
    const first = await screen.findByRole("article", { name: "your market 6" });
    await waitFor(() => expect(within(first).getByText("other account: NO")).toBeTruthy());
    expect(screen.getAllByRole("article").map((a) => a.getAttribute("aria-label"))).toEqual([
      "new market",
      "your market 6",
    ]);
  });

  it("warns before opening a market that can only void", () => {
    render(<OpenMarket deployment={live} ask={ask} expected="WAIT" />);
    expect(screen.getByText(/should void and refund both sides/)).toBeTruthy();
  });

  it("isn't offered where there is no market contract", () => {
    const none: Deployment = { ...live, contracts: { oracle: live.contracts.oracle } };
    const { container } = render(<OpenMarket deployment={none} ask={ask} />);
    expect(container.innerHTML).toBe("");
  });
});
