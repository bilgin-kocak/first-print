import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Keypair } from "@stellar/stellar-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Market, Position, Side, State } from "@first-print/bindings/market";
import { ContractCallError } from "@first-print/chain/tx";
import openQuestions from "../../../fixtures/markets/kalshi-open-questions.json";
import { Markets } from "../src/components/Markets";
import { Next, gap, holding, until } from "../src/components/Next";
import { DEPLOYMENTS, type Deployment } from "../src/data";
import { BET, accountLink, chance, isNext, keepAccount, nextPairs, openAccount, owed, pays } from "../src/next";
import type { MarketChain } from "../src/open-market";

const live = DEPLOYMENTS.find((d) => d.kind === "live")!;
const [jobs, growth] = nextPairs(live) as [ReturnType<typeof nextPairs>[number], ReturnType<typeof nextPairs>[number]];
const START = 500_000_000n;
const tag = <T extends string>(t: T) => ({ tag: t, values: undefined });
const resolved = (side: Side["tag"]): State => ({ tag: "Resolved", values: [tag(side) as Side] });
const nobody: Position = { yes: 0n, no: 0n, claimed: false };

/** The market contract in memory. Every market starts with our two stakes. */
function fakeChain(over: Partial<MarketChain> = {}) {
  const calls: string[] = [];
  const markets = new Map<bigint, Market>();
  const positions = new Map<string, Position>();
  /** What the oracle has for a market once its figure is final. */
  const answers = new Map<bigint, State>();
  const at = (id: bigint) => {
    if (!markets.has(id)) markets.set(id, { yes_pool: START, no_pool: START, state: tag("Open") } as Market);
    return markets.get(id)!;
  };
  const chain = {
    fund: async (pk: string) => void calls.push(`fund ${pk}`),
    market: async (id: bigint) => ({ ...at(id) }),
    position: async (id: bigint, pk: string) => positions.get(`${id}/${pk}`) ?? nobody,
    bet: async (kp: Keypair, id: bigint, side: Side, amount: bigint) => {
      const key = `${id}/${kp.publicKey()}`;
      const p = { ...(positions.get(key) ?? nobody) };
      const m = at(id);
      if (side.tag === "Yes") [p.yes, m.yes_pool] = [p.yes + amount, m.yes_pool + amount];
      else [p.no, m.no_pool] = [p.no + amount, m.no_pool + amount];
      positions.set(key, p);
      calls.push(`bet ${id} ${side.tag}`);
      return `t-bet-${id}`;
    },
    settle: async (_kp: Keypair, id: bigint) => {
      const state = answers.get(id);
      if (!state) throw new ContractCallError("settle", "NotReady");
      at(id).state = state;
      calls.push(`settle ${id}`);
      return `t-settle-${id}`;
    },
    claim: async (kp: Keypair, id: bigint) => {
      const key = `${id}/${kp.publicKey()}`;
      const amount = owed(at(id), positions.get(key) ?? nobody);
      positions.set(key, { ...positions.get(key)!, claimed: true });
      calls.push(`claim ${id}`);
      return { amount, tx: `t-claim-${id}` };
    },
    ...over,
  } as unknown as MarketChain;
  return { chain, calls, markets, answers };
}

const before = BigInt(jobs.closesAt - 86_400 * 3);
const after = BigInt(jobs.closesAt + 60);
const show = (chain: MarketChain, now = before) => {
  const chainFor = () => chain;
  const view = render(<Next deployment={live} now={now} chainFor={chainFor} />);
  return { at: (now: bigint) => view.rerender(<Next deployment={live} now={now} chainFor={chainFor} />), ...view };
};
const row = (version: string) => within(screen.getByRole("article", { name: new RegExp(`^${version}`) }));

beforeEach(() => {
  window.localStorage.clear();
  window.location.hash = "";
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("the pairs of markets", () => {
  it("are the live markets on the scheduled figures, first the one that closes first", () => {
    expect(nextPairs(live).map((p) => [p.figure.series.id, p.period])).toEqual([
      ["US_PAYEMS_CHG", 202612],
      ["US_REAL_GDP_SAAR", 20264],
    ]);
    for (const p of [jobs, growth]) {
      const [first, later] = p.contests;
      expect(later.record).toMatchObject({ question: p.question, betting_closes_at: p.closesAt, threshold: first.record.threshold, cmp: first.record.cmp });
      expect(Date.parse(first.releasedAt) / 1000 - p.closesAt).toBe(60);
      expect(Date.parse(later.releasedAt)).toBeGreaterThan(Date.parse(first.releasedAt));
      expect(first.record.policy).toBe("FirstPrint");
    }
    expect([jobs, growth].map((p) => p.contests[1].version)).toEqual(["First revision", "Second estimate"]);
  });

  it("ask what Kalshi's open markets ask, about the first version", () => {
    const above = openQuestions.questions.map((q) => Number(q.above));
    // Jobs are recorded in thousands, growth in tenths of a percent.
    expect(above).toEqual([Number(jobs.contests[0].record.threshold) * 1000, Number(growth.contests[0].record.threshold) / 10]);
    expect([jobs.kalshi, growth.kalshi]).toEqual(openQuestions.questions.map((q) => q.source_url));
  });

  it("need both markets, and stay out of the list of finished ones", () => {
    const one = { ...live, markets: live.markets.filter((m) => m !== jobs.contests[1].record) };
    expect(nextPairs(one).map((p) => p.period)).toEqual([20264]);
    expect(live.markets.filter(isNext)).toHaveLength(4);
    render(<Markets deployments={[{ ...live, markets: live.markets.filter(isNext) }]} />);
    expect(screen.queryAllByRole("article")).toHaveLength(0);
  });

  it("aren't shown for a deployment without them", () => {
    const { container } = render(<Next deployment={{ ...live, markets: [] } as Deployment} now={before} chainFor={() => fakeChain().chain} />);
    expect(container.textContent).toBe("");
  });
});

describe("what a bet pays", () => {
  it("is the stake's share of the whole pool, and matches what the contract owes after the bet", () => {
    const pools = { yes_pool: START, no_pool: START };
    expect(pays(pools, "Yes")).toBe((BET * (2n * START + BET)) / (START + BET));
    const m = { yes_pool: START + BET, no_pool: START, state: resolved("Yes") } as Market;
    expect(owed(m, { yes: BET, no: 0n, claimed: false })).toBe(pays(pools, "Yes"));
    expect(owed(m, { yes: BET, no: 0n, claimed: true })).toBe(0n);
    expect(owed(m, { yes: 0n, no: BET, claimed: false })).toBe(0n);
    expect(owed({ ...m, state: tag("Open") as State }, { yes: BET, no: 0n, claimed: false })).toBe(0n);
    expect(owed({ ...m, state: tag("Void") as State }, { yes: BET, no: BET, claimed: false })).toBe(2n * BET);
  });

  it("moves the odds", () => {
    expect(chance({ yes_pool: 0n, no_pool: 0n })).toBe(50);
    expect(chance({ yes_pool: 60n, no_pool: 40n })).toBe(60);
  });
});

describe("the visitor's account", () => {
  const [a, b] = [Keypair.random(), Keypair.random()];

  it("is kept in the browser", () => {
    expect(openAccount()).toBeUndefined();
    expect(keepAccount(a)).toBe(true);
    expect(openAccount()!.publicKey()).toBe(a.publicKey());
  });

  it("opens from a link, and is kept if there was none", () => {
    window.location.hash = new URL(accountLink(a)).hash;
    expect(openAccount()!.publicKey()).toBe(a.publicKey());
    window.location.hash = "";
    expect(openAccount()!.publicKey()).toBe(a.publicKey());
  });

  it("isn't replaced by a link to another one", () => {
    keepAccount(a);
    window.location.hash = new URL(accountLink(b)).hash;
    expect(openAccount()!.publicKey()).toBe(b.publicKey());
    window.location.hash = "";
    expect(openAccount()!.publicKey()).toBe(a.publicKey());
  });

  it("ignores a link or a stored value that isn't a key", () => {
    window.location.hash = "#account=SNOTAKEY";
    expect(openAccount()).toBeUndefined();
    window.localStorage.setItem("first-print/testnet-account", "nonsense");
    expect(openAccount()).toBeUndefined();
  });

  it("lasts as long as the tab when the browser stores nothing", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });
    const f = fakeChain();
    show(f.chain);
    fireEvent.click(row("First print").getByRole("button", { name: /Bet YES/ }));
    await screen.findByText(/This browser won’t store your test account/);
    expect(await row("First print").findByText(/You bet 10 XLM on YES/)).toBeTruthy();
    vi.restoreAllMocks();
  });
});

describe("Next", () => {
  it("shows both versions of the question with the pools as odds", async () => {
    const f = fakeChain();
    show(f.chain);
    expect(screen.getByText("Did the US add more than 75,000 jobs in December 2026?")).toBeTruthy();
    expect(row("First print").getByRole("img").getAttribute("aria-label")).toBe("YES 50%, NO 50%");
    expect(row("First revision").getByRole("button", { name: /Bet NO/ }).textContent).toContain("10 pays 18.3 XLM");
    fireEvent.click(screen.getByRole("button", { name: "GDP growth, Jan 28" }));
    expect(screen.getByText("Was Q4 2026 US real GDP growth above 1.5%?")).toBeTruthy();
    expect(row("Second estimate").getByText(/Out Feb 25, 2027/)).toBeTruthy();
    expect(screen.getByText("These two may refund")).toBeTruthy();
    await waitFor(() => expect(f.markets.size).toBe(4));
  });

  it("makes one account at the first bet, keeps it, and bets from it again", async () => {
    const f = fakeChain();
    show(f.chain);
    fireEvent.click(row("First print").getByRole("button", { name: /Bet YES/ }));
    const said = await row("First print").findByText(/You bet 10 XLM on YES/);
    expect(within(said).getByRole("link").getAttribute("href")).toContain("t-bet-13");
    await waitFor(() => expect(row("First print").getByRole("img").getAttribute("aria-label")).toBe("YES 55%, NO 45%"));
    fireEvent.click(row("First revision").getByRole("button", { name: /Bet NO/ }));
    await row("First revision").findByText(/You bet 10 XLM on NO/);
    const user = openAccount()!.publicKey();
    expect(f.calls).toEqual([`fund ${user}`, "bet 13 Yes", `fund ${user}`, "bet 14 No"]);
    expect(await screen.findByText(/YES stands at 55% on the first print and 45% on the first revision/)).toBeTruthy();
    expect(screen.getByText(/Visitors have added 20 XLM/)).toBeTruthy();
    expect(screen.getByText(/This browser keeps your test account/)).toBeTruthy();
  });

  it("finds the bets again on the next visit", async () => {
    const f = fakeChain();
    const kp = Keypair.random();
    keepAccount(kp);
    await f.chain.bet(kp, 13n, tag("No") as Side, BET);
    show(f.chain);
    expect(await row("First print").findByText("You have 10 XLM on NO.")).toBeTruthy();
  });

  it("asks before the figure in vain, then settles and collects", async () => {
    const f = fakeChain();
    keepAccount(Keypair.random());
    const view = show(f.chain);
    fireEvent.click(row("First print").getByRole("button", { name: /Bet YES/ }));
    await row("First print").findByText(/You bet 10 XLM on YES/);
    view.at(after);
    expect(row("First print").queryByRole("button", { name: /Bet/ })).toBeNull();
    expect(row("First print").getByText("WAIT")).toBeTruthy();
    fireEvent.click(row("First print").getByRole("button", { name: /Settle/ }));
    expect(await row("First print").findByText(/The oracle has no final figure for this version/)).toBeTruthy();

    f.answers.set(13n, resolved("Yes"));
    fireEvent.click(row("First print").getByRole("button", { name: /Settle/ }));
    await row("First print").findByText(/You settled this market/);
    expect(row("First print").getByText("YES")).toBeTruthy();
    fireEvent.click(await row("First print").findByRole("button", { name: /Collect\s*18.3 XLM/ }));
    expect(await row("First print").findByText(/You collected 18.3 XLM/)).toBeTruthy();
    await waitFor(() => expect(row("First print").queryByRole("button")).toBeNull());
  });

  it("gives a stake back when the market is void, and nothing to the losing side", async () => {
    const f = fakeChain();
    const kp = Keypair.random();
    keepAccount(kp);
    await f.chain.bet(kp, 13n, tag("Yes") as Side, BET);
    await f.chain.bet(kp, 14n, tag("Yes") as Side, BET);
    f.markets.get(13n)!.state = tag("Void") as State;
    f.markets.get(14n)!.state = resolved("No");
    show(f.chain, after);
    expect(await row("First print").findByRole("button", { name: /Collect\s*10 XLM/ })).toBeTruthy();
    expect(row("First print").getByText("VOID")).toBeTruthy();
    expect(await row("First revision").findByText("NO")).toBeTruthy();
    expect(row("First revision").queryByRole("button")).toBeNull();
  });

  it("says what went wrong and lets the visitor try again", async () => {
    let n = 0;
    const f = fakeChain({
      fund: async () => {
        if (++n === 1) throw new Error("friendbot 429");
      },
    });
    show(f.chain);
    fireEvent.click(row("First print").getByRole("button", { name: /Bet YES/ }));
    expect(await row("First print").findByText(/That didn’t go through: friendbot 429/)).toBeTruthy();
    fireEvent.click(await row("First print").findByRole("button", { name: /Bet YES/ }));
    expect(await row("First print").findByText(/You bet 10 XLM on YES/)).toBeTruthy();
  });

  it("puts a refusal in words", async () => {
    show(fakeChain({ bet: async () => Promise.reject(new ContractCallError("bet", "BettingClosed")) }).chain);
    fireEvent.click(row("First print").getByRole("button", { name: /Bet NO/ }));
    expect(await row("First print").findByText("Betting on this market is closed.")).toBeTruthy();
  });

  it("shows a failed read as one", async () => {
    show(fakeChain({ market: async () => Promise.reject(new Error("rpc down")) }).chain);
    expect(await row("First print").findByText(/The contract couldn’t be read: rpc down/)).toBeTruthy();
  });
});

describe("the words", () => {
  it("measures the gap between the percentages it shows", () => {
    expect(gap(54.5, 45.4, "First revision")).toMatch(/^YES stands at 55% on the first print and 45% on the first revision\. With real money, that gap of 10 points would/);
    expect(gap(51, 50, "Second estimate")).toContain("gap of 1 point would");
    expect(gap(50.2, 49.8, "First revision")).toMatch(/^Both versions stand at 50% YES/);
  });

  it("counts down in the largest unit that says something", () => {
    expect(until(14.6 * 86_400)).toBe("14 days");
    expect(until(47 * 3_600)).toBe("47 hours");
    expect(until(119 * 60)).toBe("119 minutes");
    expect(until(20)).toBe("1 minute");
  });

  it("lists what the account holds", () => {
    expect(holding(undefined)).toBe("");
    expect(holding({ yes: BET, no: 3n * BET, claimed: false })).toBe("You have 10 XLM on YES and 30 XLM on NO.");
  });
});
