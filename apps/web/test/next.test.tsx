import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Keypair } from "@stellar/stellar-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Market, Position, Side, State } from "@first-print/bindings/market";
import { ContractCallError, FriendbotError, TransactionFailedError } from "@first-print/chain/tx";
import openQuestions from "../../../fixtures/markets/kalshi-open-questions.json";
import { Header } from "../src/components/Header";
import { Hero } from "../src/components/Hero";
import { Markets } from "../src/components/Markets";
import { Next } from "../src/components/Next";
import type { MarketChain } from "../src/market-chain";
import {
  BET,
  betting,
  chance,
  fromVisitors,
  gap,
  holding,
  nextPairs,
  otherMarkets,
  owed,
  pays,
  startWith,
} from "../src/next";
import { accountLink, keepAccount, openAccount } from "../src/test-account";
import { live } from "./live";

const [jobs, growth] = nextPairs(live) as [
  ReturnType<typeof nextPairs>[number],
  ReturnType<typeof nextPairs>[number],
];
const START = 500_000_000n;
const tag = <T extends string>(t: T) => ({ tag: t, values: undefined });
const resolved = (side: Side["tag"]): State => ({ tag: "Resolved", values: [tag(side)] });
const nobody: Position = { yes: 0n, no: 0n, claimed: false };

/** The market contract in memory. Every market starts with our two stakes. */
function fakeChain(over: Partial<MarketChain> = {}) {
  const calls: string[] = [];
  const markets = new Map<bigint, Market>();
  const positions = new Map<string, Position>();
  /** What the oracle has for a market once its figure is final. */
  const answers = new Map<bigint, State>();
  const at = (id: bigint) => {
    if (!markets.has(id))
      markets.set(id, { yes_pool: START, no_pool: START, state: tag("Open") } as Market);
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
  return {
    at: (now: bigint) => view.rerender(<Next deployment={live} now={now} chainFor={chainFor} />),
    ...view,
  };
};
const row = (version: string) =>
  within(screen.getByRole("article", { name: new RegExp(`^${version}`) }));

beforeEach(() => {
  window.localStorage.clear();
  window.location.hash = "";
  // The errors' own texts go to the console, not to the page.
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("the pairs of markets", () => {
  it("are the live markets on the scheduled figures, first the one that closes first", () => {
    expect(nextPairs(live).map((p) => [p.figure.series.id, p.period])).toEqual([
      ["US_PAYEMS_CHG", 202612],
      ["US_REAL_GDP_SAAR", 20264],
    ]);
    for (const p of [jobs, growth]) {
      const [first, later] = p.contests;
      expect(later.record).toMatchObject({
        question: p.question,
        betting_closes_at: p.closesAt,
        threshold: first.record.threshold,
        cmp: first.record.cmp,
      });
      expect(Date.parse(first.releasedAt) / 1000 - p.closesAt).toBe(60);
      expect(Date.parse(later.releasedAt)).toBeGreaterThan(Date.parse(first.releasedAt));
      expect(first.record.policy).toBe("FirstPrint");
    }
    expect([jobs, growth].map((p) => p.contests[1].version)).toEqual([
      "First revision",
      "Second estimate",
    ]);
  });

  it("ask what Kalshi's open markets ask, about the first version", () => {
    const above = openQuestions.questions.map((q) => Number(q.above));
    // Jobs are recorded in thousands, growth in tenths of a percent.
    expect(above).toEqual([
      Number(jobs.contests[0].record.threshold) * 1000,
      Number(growth.contests[0].record.threshold) / 10,
    ]);
    expect([jobs.kalshi, growth.kalshi]).toEqual(openQuestions.questions.map((q) => q.source_url));
  });

  it("need both markets, and stay out of the list of finished ones", () => {
    const one = { ...live, markets: live.markets.filter((m) => m !== jobs.contests[1].record) };
    expect(nextPairs(one).map((p) => p.period)).toEqual([20264]);
    const shown = (d: typeof live) =>
      live.markets.filter((m) => !otherMarkets(d).includes(m)).map((m) => m.id);
    expect(shown(live)).toEqual([13, 14, 15, 16]);
    // A market without its other half is listed with the rest, not left out of both places.
    expect(otherMarkets(one)).toContain(jobs.contests[0].record);
    const paired = live.markets.filter((m) => shown(live).includes(m.id));
    render(<Markets deployments={[{ ...live, markets: paired }]} now={before} />);
    expect(screen.queryAllByRole("article")).toHaveLength(0);
  });

  it("aren't shown for a deployment without them", () => {
    const { container } = render(
      <Next
        deployment={{ ...live, markets: [] }}
        now={before}
        chainFor={() => fakeChain().chain}
      />,
    );
    expect(container.textContent).toBe("");
  });

  it("open on the one that still takes bets, or else on the one whose next figure is due first", () => {
    const due = (p: typeof jobs, i: 0 | 1) => Date.parse(p.contests[i].releasedAt) / 1000;
    const at = (now: number) => [jobs, growth][startWith([jobs, growth], now)];
    expect(at(jobs.closesAt - 1)).toBe(jobs);
    expect(at(jobs.closesAt)).toBe(growth);
    expect(at(growth.closesAt - 1)).toBe(growth);
    expect(at(due(growth, 0) + 1)).toBe(jobs);
    expect(at(due(jobs, 1) + 1)).toBe(growth);
    expect(at(due(growth, 1) + 1)).toBe(jobs);
  });

  it("are linked from the top of the page while they take bets, and as markets afterwards", () => {
    expect([
      betting(live, before),
      betting(live, BigInt(growth.closesAt)),
      betting({ ...live, markets: [] }, before),
      betting(undefined, before),
    ]).toEqual(["open", "closed", undefined, undefined]);
    const links = (state: ReturnType<typeof betting>) => {
      const { container, unmount } = render(
        <>
          <Header betting={state} />
          <Hero deployments={[]} betting={state} />
        </>,
      );
      const said = [...container.querySelectorAll('a[href="#next"]')].map((a) => a.textContent);
      unmount();
      return said;
    };
    expect(links("open")).toEqual(["Open markets", "Bet on the next number"]);
    expect(links("closed")).toEqual(["Markets"]);
    expect(links(undefined)).toEqual([]);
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
    expect(owed({ ...m, state: tag("Open") }, { yes: BET, no: 0n, claimed: false })).toBe(0n);
    expect(owed({ ...m, state: tag("Void") }, { yes: BET, no: BET, claimed: false })).toBe(
      2n * BET,
    );
  });

  it("moves the odds", () => {
    expect(chance({ yes_pool: 0n, no_pool: 0n })).toBe(50);
    expect(chance({ yes_pool: 60n, no_pool: 40n })).toBe(60);
  });

  it("is told apart from our own first bets", () => {
    const ours = { yes_pool: START, no_pool: START } as Market;
    expect(fromVisitors(jobs, {})).toBe(0n);
    expect(fromVisitors(jobs, { 13: { market: ours }, 14: {} })).toBe(0n);
    expect(
      fromVisitors(jobs, {
        13: { market: { ...ours, yes_pool: START + BET } },
        14: { market: { ...ours, no_pool: START + 2n * BET } },
      }),
    ).toBe(3n * BET);
  });
});

describe("the visitor's account", () => {
  const [a, b] = [Keypair.random(), Keypair.random()];

  it("is kept in the browser", () => {
    expect(openAccount()).toBeUndefined();
    keepAccount(a);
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
    const line = await screen.findByText(/This browser won’t store your test account/);
    expect(line.textContent).toMatch(
      /Save the link to it \(copy\) before you close this tab, or you can’t collect\./,
    );
    expect(await row("First print").findByText(/You bet 10 XLM on YES/)).toBeTruthy();
    // The link is there to keep even if the browser lets nothing be copied.
    const link = within(line).getByRole("link", { name: "the link to it" }).getAttribute("href")!;
    window.location.hash = new URL(link).hash;
    expect(line.textContent).toContain(openAccount()!.publicKey().slice(0, 6));
  });

  it("is the one another tab has made in the meantime", async () => {
    const f = fakeChain();
    show(f.chain);
    keepAccount(b);
    fireEvent.click(row("First print").getByRole("button", { name: /Bet YES/ }));
    await row("First print").findByText(/You bet 10 XLM on YES/);
    expect(f.calls).toEqual([`fund ${b.publicKey()}`, "bet 13 Yes"]);
    expect(openAccount()!.publicKey()).toBe(b.publicKey());
  });

  it("shows up in a tab that was opened before another tab made it", async () => {
    const f = fakeChain();
    show(f.chain);
    await f.chain.bet(b, 13n, tag("Yes"), BET);
    keepAccount(b);
    fireEvent(window, new StorageEvent("storage"));
    expect(await row("First print").findByText("You have 10 XLM on YES.")).toBeTruthy();
    // One that is already open stays.
    keepAccount(a);
    fireEvent(window, new StorageEvent("storage"));
    expect(row("First print").getByText("You have 10 XLM on YES.")).toBeTruthy();
  });

  it("gets no credit for a bet that another one is still placing when its link is opened", async () => {
    const f = fakeChain();
    const place = f.chain.bet;
    let land: () => void = () => {};
    f.chain.bet = async (...args) => {
      await new Promise<void>((r) => (land = r));
      return place(...args);
    };
    keepAccount(a);
    await place(b, 13n, tag("No"), BET);
    show(f.chain);
    fireEvent.click(await row("First print").findByRole("button", { name: /Bet YES/ }));
    await row("First print").findByText("Placing the bet…");
    window.location.hash = new URL(accountLink(b)).hash;
    fireEvent(window, new HashChangeEvent("hashchange"));
    land();
    expect(await row("First print").findByText("You have 10 XLM on NO.")).toBeTruthy();
    expect(row("First print").queryByText(/You bet/)).toBeNull();
    expect(row("First print").getByRole("img", { name: "YES 50%, NO 50%" })).toBeTruthy();
  });

  it("changes when a link to one is opened in the same tab, and the page says which one it is", async () => {
    const f = fakeChain();
    keepAccount(a);
    await f.chain.bet(a, 13n, tag("Yes"), BET);
    await f.chain.bet(b, 13n, tag("No"), BET);
    show(f.chain);
    expect(await row("First print").findByText("You have 10 XLM on YES.")).toBeTruthy();
    expect(screen.getByText(/This browser keeps your test account/)).toBeTruthy();
    window.location.hash = new URL(accountLink(b)).hash;
    fireEvent(window, new HashChangeEvent("hashchange"));
    expect(row("First print").queryByText("You have 10 XLM on YES.")).toBeNull();
    expect(await row("First print").findByText("You have 10 XLM on NO.")).toBeTruthy();
    expect(
      screen.getByText(/This browser keeps another test account. This one came with your link:/),
    ).toBeTruthy();
    // A link that holds no account changes nothing.
    window.location.hash = "#account=nonsense";
    fireEvent(window, new HashChangeEvent("hashchange"));
    expect(await row("First print").findByText("You have 10 XLM on YES.")).toBeTruthy();
  });
});

describe("Next", () => {
  it("shows both versions of the question with the pools as odds", async () => {
    const f = fakeChain();
    show(f.chain);
    expect(screen.getByText("Did the US add more than 75,000 jobs in December 2026?")).toBeTruthy();
    expect(await row("First print").findByRole("img", { name: "YES 50%, NO 50%" })).toBeTruthy();
    expect(row("First revision").getByRole("button", { name: /Bet NO/ }).textContent).toContain(
      "10 pays 18.3 XLM",
    );
    fireEvent.click(screen.getByRole("button", { name: "GDP growth, Jan 28" }));
    expect(screen.getByText("Was Q4 2026 US real GDP growth above 1.5%?")).toBeTruthy();
    expect(row("Second estimate").getByText(/Out Feb 25, 2027/)).toBeTruthy();
    expect(screen.getByText("These two may refund")).toBeTruthy();
    await waitFor(() => expect(f.markets.size).toBe(4));
  });

  it("shows no odds before the contract has given any", () => {
    const never = new Promise<Market>(() => {});
    const view = show(fakeChain({ market: () => never }).chain);
    expect(
      row("First print").getByRole("img", { name: "The odds haven’t been read" }).textContent,
    ).toBe("");
    expect(row("First print").getByRole("button", { name: /Bet YES/ }).textContent).toBe(
      "Bet YES10 XLM",
    );
    expect(view.container.querySelector(".next-slope")).toBeNull();
    expect(screen.getByText("Reading the odds from the two markets…")).toBeTruthy();
    view.at(after);
    expect(row("First print").getByText("…")).toBeTruthy();
    expect(row("First print").queryByText("WAIT")).toBeNull();
    expect(row("First print").queryByRole("button")).toBeNull();
  });

  it("opens on the pair that still takes bets, and stops inviting to bet once none does", async () => {
    show(fakeChain().chain, BigInt(jobs.closesAt));
    expect(screen.getByText("Was Q4 2026 US real GDP growth above 1.5%?")).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: "Now bet on a number that isn’t out yet" }),
    ).toBeTruthy();
    cleanup();
    show(fakeChain().chain, BigInt(growth.closesAt));
    expect(
      screen.getByRole("heading", { name: "One number, a market on each version" }),
    ).toBeTruthy();
    expect(
      screen.getByText(
        /Betting has closed\. Once a version is final on the oracle, anyone can settle its market\./,
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/your first bet/)).toBeNull();
    expect(await row("Second estimate").findByText("WAIT")).toBeTruthy();
  });

  it("speaks of a forecast, a coming answer and a refund only while there is one to come", async () => {
    const said = async (
      f: ReturnType<typeof fakeChain>,
      now: bigint,
      figure: string,
      stamps: readonly [string, string],
    ) => {
      const { container } = show(f.chain, now);
      fireEvent.click(screen.getByRole("button", { name: figure }));
      const articles = screen.getAllByRole("article");
      await waitFor(() =>
        expect(articles.map((a) => a.querySelector(".stamp")?.textContent)).toEqual(stamps),
      );
      const text = container.textContent;
      cleanup();
      return text;
    };
    const f = fakeChain();
    const late = BigInt(growth.closesAt + 86_400 * 40);
    await f.chain.market(13n);
    f.markets.set(13n, { yes_pool: START, no_pool: START, state: resolved("Yes") } as Market);
    const half = await said(f, late, "Jobs, Jan 8", ["YES", "WAIT"]);
    expect(half).not.toMatch(/forecast/);
    expect(half).toMatch(/Once a version is final on the oracle, anyone can settle its market\./);

    expect(await said(f, late, "GDP growth, Jan 28", ["WAIT", "WAIT"])).toMatch(
      /These two may refund.*/,
    );
    f.markets.set(15n, { yes_pool: START, no_pool: START, state: resolved("Yes") } as Market);
    f.markets.set(16n, { yes_pool: START, no_pool: START, state: tag("Void") } as Market);
    const over = await said(f, late, "GDP growth, Jan 28", ["YES", "VOID"]);
    expect(over).toContain("Betting has closed.");
    expect(over).not.toMatch(/forecast|Once a version is final|may refund/);
  });

  it("offers to settle a market only once its figure can be out", async () => {
    const view = show(fakeChain().chain);
    view.at(BigInt(jobs.closesAt));
    expect(await row("First print").findByText("WAIT")).toBeTruthy();
    expect(row("First print").queryByRole("button")).toBeNull();
    view.at(after);
    expect(row("First print").getByRole("button", { name: /Settle/ })).toBeTruthy();
    expect(row("First revision").queryByRole("button")).toBeNull();
  });

  it("reads the pools again while it is on screen, but not while a read is still running", async () => {
    vi.useFakeTimers();
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({
      top: 0,
      bottom: 500,
    } as DOMRect);
    let asked = 0;
    let answer: () => void = () => {};
    const slow = fakeChain({
      market: () => {
        asked++;
        return new Promise(
          (r) =>
            (answer = () => r({ yes_pool: START, no_pool: START, state: tag("Open") } as Market)),
        );
      },
    });
    show(slow.chain);
    await vi.advanceTimersByTimeAsync(40_000);
    expect(asked).toBe(2);
    cleanup();
    const f = fakeChain();
    const market = vi.spyOn(f.chain, "market");
    show(f.chain);
    await vi.advanceTimersByTimeAsync(25_000);
    expect(market).toHaveBeenCalledTimes(6);
    answer();
  });

  it("makes one account at the first bet, keeps it, and bets from it again", async () => {
    const f = fakeChain();
    show(f.chain);
    fireEvent.click(row("First print").getByRole("button", { name: /Bet YES/ }));
    await row("First print").findByText(/You bet 10 XLM on YES/);
    expect(row("First print").getByRole("link").getAttribute("href")).toContain("t-bet-13");
    await waitFor(() =>
      expect(row("First print").getByRole("img").getAttribute("aria-label")).toBe(
        "YES 55%, NO 45%",
      ),
    );
    fireEvent.click(row("First revision").getByRole("button", { name: /Bet NO/ }));
    await row("First revision").findByText(/You bet 10 XLM on NO/);
    const user = openAccount()!.publicKey();
    expect(f.calls).toEqual([`fund ${user}`, "bet 13 Yes", `fund ${user}`, "bet 14 No"]);
    expect(
      await screen.findByText(/YES stands at 55% on the first print and 45% on the first revision/),
    ).toBeTruthy();
    expect(screen.getByText(/Visitors have added 20 XLM/)).toBeTruthy();
    expect(screen.getByText(/This browser keeps your test account/)).toBeTruthy();
  });

  it("finds the bets again on the next visit", async () => {
    const f = fakeChain();
    const kp = Keypair.random();
    keepAccount(kp);
    await f.chain.bet(kp, 13n, tag("No"), BET);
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
    expect(
      await row("First print").findByText(/The oracle has no final figure for this version/),
    ).toBeTruthy();

    f.answers.set(13n, resolved("Yes"));
    fireEvent.click(row("First print").getByRole("button", { name: /Settle/ }));
    await row("First print").findByText(/You settled this market/);
    expect(row("First print").getByText("YES")).toBeTruthy();
    expect(row("First print").getByText(/You had 10 XLM on YES, and YES won\./)).toBeTruthy();
    const collect = await row("First print").findByRole("button", { name: /Collect\s*18.3 XLM/ });
    collect.focus();
    fireEvent.click(collect);
    expect(await row("First print").findByText("You collected 18.3 XLM.")).toBeTruthy();
    await waitFor(() => expect(row("First print").queryByRole("button")).toBeNull());
    // The button is gone, so its message has the keyboard's focus now.
    expect(document.activeElement).toBe(row("First print").getByRole("status"));
  });

  it("drops a refusal once someone else has settled the market", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({
      top: 0,
      bottom: 500,
    } as DOMRect);
    const f = fakeChain();
    const kp = Keypair.random();
    keepAccount(kp);
    await f.chain.bet(kp, 13n, tag("Yes"), BET);
    show(f.chain, after);
    fireEvent.click(screen.getByRole("button", { name: "Jobs, Jan 8" }));
    fireEvent.click(await row("First print").findByRole("button", { name: /Settle/ }));
    await row("First print").findByText(/Not yet\./);
    f.markets.get(13n)!.state = resolved("Yes");
    await vi.advanceTimersByTimeAsync(12_000);
    expect(await row("First print").findByRole("button", { name: /Collect/ })).toBeTruthy();
    expect(row("First print").queryByText(/Not yet/)).toBeNull();
    expect(row("First print").getByText("This market has settled.")).toBeTruthy();
  });

  it("keeps the focus on a button that can't be pressed right now, and takes no second press", async () => {
    const f = fakeChain();
    show(f.chain);
    const yes = row("First print").getByRole("button", { name: /Bet YES/ });
    yes.focus();
    for (let i = 0; i < 3; i++) fireEvent.click(yes);
    expect(yes.getAttribute("aria-disabled")).toBe("true");
    await row("First print").findByText(/You bet 10 XLM on YES/);
    expect(yes.getAttribute("aria-disabled")).toBeNull();
    expect(document.activeElement).toBe(yes);
    expect(f.calls.filter((c) => c.startsWith("bet"))).toEqual(["bet 13 Yes"]);
  });

  it("says what became of a bet when the page is opened again later", async () => {
    const f = fakeChain();
    const kp = Keypair.random();
    keepAccount(kp);
    await f.chain.bet(kp, 13n, tag("Yes"), BET);
    await f.chain.bet(kp, 14n, tag("Yes"), BET);
    f.markets.get(13n)!.state = resolved("Yes");
    f.markets.get(14n)!.state = resolved("No");
    await f.chain.claim(kp, 13n);
    show(f.chain, after);
    fireEvent.click(screen.getByRole("button", { name: "Jobs, Jan 8" }));
    expect(await row("First print").findByText("You collected 18.3 XLM.")).toBeTruthy();
    expect(
      await row("First revision").findByText("You had 10 XLM on YES, and NO won."),
    ).toBeTruthy();
  });

  it("gives a stake back when the market is void, and nothing to the losing side", async () => {
    const f = fakeChain();
    const kp = Keypair.random();
    keepAccount(kp);
    await f.chain.bet(kp, 13n, tag("Yes"), BET);
    await f.chain.bet(kp, 14n, tag("Yes"), BET);
    f.markets.get(13n)!.state = tag("Void");
    f.markets.get(14n)!.state = resolved("No");
    show(f.chain, after);
    fireEvent.click(screen.getByRole("button", { name: "Jobs, Jan 8" }));
    expect(
      await row("First print").findByRole("button", { name: /Collect\s*10 XLM/ }),
    ).toBeTruthy();
    expect(row("First print").getByText("VOID")).toBeTruthy();
    expect(await row("First revision").findByText("NO")).toBeTruthy();
    expect(row("First revision").queryByRole("button")).toBeNull();
  });

  it("says what went wrong and lets the visitor try again", async () => {
    let n = 0;
    const f = fakeChain({
      fund: async () => {
        if (++n === 1)
          throw new FriendbotError(
            `friendbot 429 for ${Keypair.random().publicKey()} (try 4 of 4): {"status": 429}`,
          );
      },
    });
    show(f.chain);
    fireEvent.click(row("First print").getByRole("button", { name: /Bet YES/ }));
    await row("First print").findByText(
      "That didn’t go through: friendbot, which makes the test accounts, didn’t answer. You can try again.",
    );
    // Nothing was made, so the page shows no account yet.
    expect(screen.queryByText(/test account G/)).toBeNull();
    fireEvent.click(await row("First print").findByRole("button", { name: /Bet YES/ }));
    expect(await row("First print").findByText(/You bet 10 XLM on YES/)).toBeTruthy();
  });

  it("shows a bet that landed although its answer got lost, and doesn't ask for it again", async () => {
    const f = fakeChain();
    const bet = f.chain.bet;
    f.chain.bet = async (...args) => {
      await bet(...args);
      throw new Error("fetch failed");
    };
    show(f.chain);
    fireEvent.click(row("First print").getByRole("button", { name: /Bet YES/ }));
    expect(await row("First print").findByText("You bet 10 XLM on YES.")).toBeTruthy();
    expect(row("First print").queryByText(/go through|gone through|fetch failed/)).toBeNull();
  });

  it("doesn't call a bet with a lost answer failed, and says so once it lands", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({
      top: 0,
      bottom: 500,
    } as DOMRect);
    const f = fakeChain();
    const bet = f.chain.bet;
    let land: () => Promise<unknown> = async () => {};
    f.chain.bet = async (...args) => {
      land = () => bet(...args);
      throw new Error("fetch failed");
    };
    show(f.chain);
    fireEvent.click(row("First print").getByRole("button", { name: /Bet YES/ }));
    await row("First print").findByText(
      "That may not have gone through: the network gave no clear answer. If the bet landed, it shows here within a minute.",
    );
    await land();
    await vi.advanceTimersByTimeAsync(12_000);
    expect(await row("First print").findByText("You bet 10 XLM on YES.")).toBeTruthy();
    expect(row("First print").queryByText(/may not have/)).toBeNull();
  });

  it("links a transaction that failed on the ledger", async () => {
    const hash = "ab".repeat(32);
    show(
      fakeChain({
        bet: async () => Promise.reject(new TransactionFailedError("bet", hash, "FAILED")),
      }).chain,
    );
    fireEvent.click(row("First print").getByRole("button", { name: /Bet YES/ }));
    await row("First print").findByText(
      "That didn’t go through: the transaction failed on the ledger. You can try again.",
    );
    expect(
      row("First print").getByRole("link", { name: "See it on testnet" }).getAttribute("href"),
    ).toContain(hash);
  });

  it("shows the whole position beside the message about the last bet", async () => {
    const f = fakeChain();
    show(f.chain);
    fireEvent.click(row("First print").getByRole("button", { name: /Bet YES/ }));
    await row("First print").findByText("You bet 10 XLM on YES.");
    expect(row("First print").queryByText(/You have/)).toBeNull();
    fireEvent.click(row("First print").getByRole("button", { name: /Bet NO/ }));
    await row("First print").findByText("You bet 10 XLM on NO.");
    expect(
      await row("First print").findByText(/You have 10 XLM on YES and 10 XLM on NO\./),
    ).toBeTruthy();
  });

  it("adds what became of a bet to the message about it", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({
      top: 0,
      bottom: 500,
    } as DOMRect);
    const f = fakeChain();
    show(f.chain);
    fireEvent.click(row("First print").getByRole("button", { name: /Bet YES/ }));
    await row("First print").findByText("You bet 10 XLM on YES.");
    f.markets.get(13n)!.state = resolved("No");
    await vi.advanceTimersByTimeAsync(12_000);
    await waitFor(() =>
      expect(row("First print").getByRole("status").textContent).toBe(
        "You bet 10 XLM on YES. See it on testnet You had 10 XLM on YES, and NO won.",
      ),
    );
  });

  it("says once what was collected, when the answer got lost too", async () => {
    const f = fakeChain();
    const kp = Keypair.random();
    keepAccount(kp);
    await f.chain.bet(kp, 13n, tag("Yes"), BET);
    f.markets.get(13n)!.state = resolved("Yes");
    const claim = f.chain.claim;
    f.chain.claim = async (...args) => {
      await claim(...args);
      throw new Error("fetch failed");
    };
    show(f.chain, after);
    fireEvent.click(screen.getByRole("button", { name: "Jobs, Jan 8" }));
    fireEvent.click(await row("First print").findByRole("button", { name: /Collect/ }));
    await waitFor(() =>
      expect(row("First print").getByRole("status").textContent.trim()).toBe(
        "You collected 18.3 XLM.",
      ),
    );
  });

  it("puts a refusal in words", async () => {
    show(
      fakeChain({ bet: async () => Promise.reject(new ContractCallError("bet", "BettingClosed")) })
        .chain,
    );
    fireEvent.click(row("First print").getByRole("button", { name: /Bet NO/ }));
    expect(await row("First print").findByText("Betting on this market is closed.")).toBeTruthy();
  });

  it("shows a failed read as one", async () => {
    const view = show(
      fakeChain({ market: async () => Promise.reject(new Error("rpc down")) }).chain,
    );
    expect(
      await row("First print").findByText(/The contract couldn’t be read just now\./),
    ).toBeTruthy();
    expect(view.container.textContent).not.toMatch(/rpc down|%/);
    view.at(after);
    expect(row("First print").getByText("?")).toBeTruthy();
  });
});

describe("the words", () => {
  it("measures the gap between the percentages it shows", () => {
    expect(gap(54.5, 45.4, "First revision")).toMatch(
      /^YES stands at 55% on the first print and 45% on the first revision\. With real money, that gap of 10 points would/,
    );
    expect(gap(51, 50, "Second estimate")).toContain("gap of 1 point would");
    expect(gap(50.2, 49.8, "First revision")).toMatch(/^Both versions stand at 50% YES/);
  });

  it("lists what the account holds", () => {
    expect(holding(undefined)).toBe("");
    expect(holding(nobody)).toBe("");
    expect(holding({ yes: BET, no: 3n * BET, claimed: false })).toBe(
      "You have 10 XLM on YES and 30 XLM on NO.",
    );
  });

  it("says what became of it once the market has settled", () => {
    const m = (state: State) => ({ yes_pool: START + BET, no_pool: START, state }) as Market;
    const p = { yes: BET, no: 0n, claimed: false };
    expect(holding(p, m(tag("Open")))).toBe("You have 10 XLM on YES.");
    expect(holding(p, m(resolved("No")))).toBe("You had 10 XLM on YES, and NO won.");
    expect(holding(p, m(tag("Void")))).toBe(
      "You had 10 XLM on YES. Everyone gets their stake back.",
    );
    expect(holding({ ...p, claimed: true }, m(resolved("Yes")))).toBe("You collected 18.3 XLM.");
    expect(holding({ ...p, claimed: true }, m(tag("Void")))).toBe("You collected 10 XLM.");
  });
});
