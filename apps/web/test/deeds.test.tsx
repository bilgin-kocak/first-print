/**
 * A bet, a settlement and a payout, call by call: what the page asks for, what it stores and when,
 * and which answer it believes. Every answer waits until the test gives it, so the tests can lose
 * one or let it come late.
 */
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { Keypair } from "@stellar/stellar-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Market, Position, Side, State } from "@first-print/bindings/market";
import { ContractCallError, FriendbotError } from "@first-print/chain/tx";
import { Next } from "../src/components/Next";
import type { MarketChain } from "../src/market-chain";
import { BET, nextPairs } from "../src/next";
import { accountLink, keepAccount, keptAccount } from "../src/test-account";
import { live } from "./live";

const [jobs] = nextPairs(live) as [ReturnType<typeof nextPairs>[number]];
const START = 500_000_000n;
const open: State = { tag: "Open", values: undefined };
const yesWon = { tag: "Resolved", values: [{ tag: "Yes", values: undefined }] } as unknown as State;
/** A market with our two stakes and what visitors have added. */
const pools = (yes = 0n, no = 0n, state: State = open) =>
  ({
    yes_pool: START + yes,
    no_pool: START + no,
    state,
    answer: { tag: "NotAsked", values: undefined },
  }) as Market;
const has = (yes = 0n, no = 0n, claimed = false): Position => ({ yes, no, claimed });

const [a, b] = [Keypair.random(), Keypair.random()];

/**
 * The market contract, friendbot and the browser's storage. `log` has what was asked of them, in
 * order.
 */
function network() {
  const log: string[] = [];
  const waiting: Array<{
    call: string;
    resolve: (v: unknown) => void;
    reject: (e: Error) => void;
  }> = [];
  const names = new Map([
    [a.publicKey(), "a"],
    [b.publicKey(), "b"],
  ]);
  /** An account that the page has made is "new", and a second one would be "new 2". */
  const name = (pk: string) => {
    if (!names.has(pk)) names.set(pk, names.size > 2 ? `new ${names.size - 1}` : "new");
    return names.get(pk)!;
  };
  const ask = (call: string) => {
    log.push(call);
    return new Promise((resolve, reject) => waiting.push({ call, resolve, reject }));
  };
  const chain = {
    fund: (pk: string) => ask(`fund ${name(pk)}`),
    market: (id: bigint) => ask(`market ${id}`),
    position: (id: bigint, pk: string) => ask(`position ${id} of ${name(pk)}`),
    bet: (kp: Keypair, id: bigint, side: Side, amount: bigint) =>
      ask(`bet ${id} ${side.tag} ${amount} from ${name(kp.publicKey())}`),
    settle: (kp: Keypair, id: bigint) => ask(`settle ${id} from ${name(kp.publicKey())}`),
    claim: (kp: Keypair, id: bigint) => ask(`claim ${id} from ${name(kp.publicKey())}`),
  } as unknown as MarketChain;
  const store = Storage.prototype.setItem;
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
    log.push(`store ${name(Keypair.fromSecret(value).publicKey())}`);
    store.call(this, key, value);
  });
  /**
   * The oldest call of that name that still waits for its answer, or with `newest` the last one.
   */
  const take = (call: string, newest = false) => {
    const i = newest
      ? waiting.findLastIndex((w) => w.call === call)
      : waiting.findIndex((w) => w.call === call);
    if (i < 0)
      throw new Error(
        `nobody waits for "${call}", only for ${waiting.map((w) => w.call).join(", ")}`,
      );
    return waiting.splice(i, 1)[0]!;
  };
  return {
    chain,
    /** What was asked since the last look at the log. */
    asked: () => log.splice(0),
    give: (call: string, answer?: unknown, newest?: boolean) =>
      act(async () => take(call, newest).resolve(answer)),
    lose: (call: string, error: Error) => act(async () => take(call).reject(error)),
    /** Answers a read of both markets, as `user` sees them. */
    async read(
      user?: string,
      [first, later]: readonly [Market, Market] = [pools(), pools()],
      position = has(),
    ) {
      for (const [id, m] of [
        [13, first],
        [14, later],
      ] as const) {
        await this.give(`market ${id}`, m);
        if (user) await this.give(`position ${id} of ${user}`, position);
      }
    },
  };
}

const before = BigInt(jobs.closesAt - 86_400 * 3);
const after = BigInt(jobs.closesAt + 60);
function show(chain: MarketChain, now = before) {
  const view = render(<Next deployment={live} now={now} chainFor={() => chain} />);
  if (now !== before) fireEvent.click(screen.getByRole("button", { name: "Jobs, Jan 8" }));
  return view;
}
const row = (version: string) =>
  within(screen.getByRole("article", { name: new RegExp(`^${version}`) }));
const said = (version = "First print") =>
  row(version).getByRole("status").textContent.replace(/\s+/g, " ").trim();
const press = (button: RegExp, version = "First print") =>
  fireEvent.click(row(version).getByRole("button", { name: button }));
const openLink = (hash: string) => {
  window.location.hash = hash;
  fireEvent(window, new HashChangeEvent("hashchange"));
};
const onScreen = (top: number, bottom: number) =>
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({ top, bottom } as DOMRect);
const readsOf = (user?: string) =>
  [13, 14].flatMap((id) => [`market ${id}`, ...(user ? [`position ${id} of ${user}`] : [])]);
const lost = new Error("fetch failed");

beforeEach(() => {
  window.localStorage.clear();
  window.location.hash = "";
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("the first bet in a browser", () => {
  it("stores the account before anything is asked for it, then funds it, bets and reads the market again", async () => {
    const n = network();
    show(n.chain);
    expect(n.asked()).toEqual(readsOf());
    await n.read();

    press(/Bet YES/);
    expect(said()).toBe("Making your test account…");
    expect(said("First revision")).toBe("");
    expect(n.asked()).toEqual(["store new", "position 13 of new", "fund new"]);
    for (const bet of screen.getAllByRole("button", { name: /^Bet/ }))
      expect(bet.getAttribute("aria-disabled")).toBe("true");

    await n.give("position 13 of new", has());
    expect(n.asked()).toEqual([]);
    // An account that friendbot hasn't funded isn't one yet.
    expect(screen.queryByText(/test account G/)).toBeNull();
    await n.give("fund new");
    expect(said()).toBe("Placing the bet…");
    expect(screen.getByText(/This browser keeps your test account/).textContent).toContain(
      keptAccount()!.publicKey().slice(0, 6),
    );
    // The page shows an account now, so it also asks what that has in both markets.
    expect(n.asked()).toEqual([`bet 13 Yes ${BET} from new`, ...readsOf("new")]);
    await n.read("new");

    await n.give(`bet 13 Yes ${BET} from new`, "t-bet");
    expect(said()).toBe("You bet 10 XLM on YES. See it on testnet");
    expect(row("First print").getByRole("link").getAttribute("href")).toContain("t-bet");
    for (const bet of screen.getAllByRole("button", { name: /^Bet/ }))
      expect(bet.getAttribute("aria-disabled")).toBeNull();
    expect(n.asked()).toEqual(["market 13", "position 13 of new"]);
    await n.give("market 13", pools(BET));
    await n.give("position 13 of new", has(BET));
    expect(said()).toBe("You bet 10 XLM on YES. See it on testnet");
    expect(row("First print").getByRole("img").getAttribute("aria-label")).toBe("YES 55%, NO 45%");
  });

  it("uses the stored account again if friendbot didn't answer the first time", async () => {
    const n = network();
    show(n.chain);
    await n.read();
    press(/Bet NO/);
    await n.give("position 13 of new", has());
    n.asked();
    await n.lose("fund new", new FriendbotError("friendbot 429"));
    expect(said()).toMatch(
      /^That didn’t go through: friendbot, which makes the test accounts, didn’t answer\. You can try again\.$/,
    );
    expect(screen.queryByText(/test account G/)).toBeNull();
    expect(n.asked()).toEqual(["market 13", "position 13 of new"]);

    press(/Bet NO/);
    expect(said()).toBe("Placing the bet…");
    expect(n.asked()).toEqual(["position 13 of new", "fund new"]);
  });

  it("makes an account for a visitor who only settles a market, too", async () => {
    const n = network();
    show(n.chain, after);
    await n.read();
    n.asked();
    press(/Settle/);
    expect(said()).toBe("Making your test account…");
    expect(n.asked()).toEqual(["store new", "position 13 of new", "fund new"]);
    await n.give("position 13 of new", has());
    await n.give("fund new");
    expect(said()).toBe("Asking the contract to settle…");
    expect(n.asked()).toEqual(["settle 13 from new", ...readsOf("new")]);
    await n.give("settle 13 from new", "t-settle");
    expect(row("First print").queryByRole("button")).toBeNull();
    await n.read("new", [pools(0n, 0n, yesWon), pools()]);
    expect(said()).toBe("You settled this market. See it on testnet");
  });
});

describe("an account that the browser keeps", () => {
  beforeEach(() => keepAccount(a));

  it("bets without being stored again", async () => {
    const n = network();
    show(n.chain);
    expect(n.asked()).toEqual(readsOf("a"));
    await n.read("a");
    press(/Bet NO/, "First revision");
    expect(said("First revision")).toBe("Placing the bet…");
    expect(said()).toBe("");
    expect(n.asked()).toEqual(["position 14 of a", "fund a"]);
    // Neither answer alone is enough to go on.
    await n.give("fund a");
    expect(n.asked()).toEqual([]);
    await n.give("position 14 of a", has());
    expect(n.asked()).toEqual([`bet 14 No ${BET} from a`]);
    await n.give(`bet 14 No ${BET} from a`, "t-bet");
    expect(n.asked()).toEqual(["market 14", "position 14 of a"]);
  });

  it("collects, and says how much the contract paid", async () => {
    const n = network();
    show(n.chain, after);
    const won: [Market, Market] = [pools(BET, 0n, yesWon), pools(BET)];
    await n.read("a", won, has(BET));
    n.asked();
    press(/Collect/);
    expect(said()).toBe("Collecting…");
    expect(n.asked()).toEqual(["position 13 of a", "fund a"]);
    await n.give("position 13 of a", has(BET));
    await n.give("fund a");
    await n.give("claim 13 from a", { amount: 183_333_333n, tx: "t-claim" });
    // Already before the contract is read again, there is nothing left to press.
    expect(said()).toMatch(/^You collected 18\.3 XLM\./);
    expect(row("First print").queryByRole("button")).toBeNull();
    expect(n.asked()).toEqual(["claim 13 from a", "market 13", "position 13 of a"]);
    await n.give("market 13", won[0]);
    await n.give("position 13 of a", has(BET, 0n, true));
    expect(said()).toBe("You collected 18.3 XLM. See it on testnet");
    expect(row("First print").queryByRole("button")).toBeNull();
  });

  it("doesn't claim that a bet landed if it can't know what the account had before", async () => {
    const n = network();
    show(n.chain);
    await n.read("a");
    press(/Bet YES/);
    await n.lose("position 13 of a", lost);
    await n.give("fund a");
    await n.lose(`bet 13 Yes ${BET} from a`, lost);
    const unsure =
      "That may not have gone through: the network gave no clear answer. If the bet landed, it shows here within a minute.";
    expect(said()).toBe(unsure);
    await n.give("market 13", pools(BET));
    await n.give("position 13 of a", has(BET));
    expect(said()).toBe(`${unsure} You have 10 XLM on YES.`);
  });

  it("tells a refusal from a call that got lost, and a bet that landed from an older one", async () => {
    const n = network();
    show(n.chain);
    await n.read("a", undefined, has(BET));
    const bet = async (fail: Error, position: Position) => {
      press(/Bet YES/);
      await n.give("position 13 of a", has(BET));
      await n.give("fund a");
      await n.lose(`bet 13 Yes ${BET} from a`, fail);
      await n.give("market 13", pools(position.yes));
      await n.give("position 13 of a", position);
      return said();
    };
    expect(await bet(lost, has(BET))).toMatch(
      /^That may not have gone through: .* You have 10 XLM on YES\.$/,
    );
    expect(await bet(lost, has(2n * BET))).toBe("You bet 10 XLM on YES. You have 20 XLM on YES.");
    expect(await bet(new ContractCallError("bet", "BettingClosed"), has(BET))).toBe(
      "Betting on this market is closed. You have 10 XLM on YES.",
    );
    expect(await bet(new ContractCallError("bet", "BalanceError"), has(BET))).toBe(
      "This account doesn’t have enough test XLM left for that. You have 10 XLM on YES.",
    );
  });
});

describe("another account's link", () => {
  beforeEach(() => keepAccount(a));

  it("opened during a bet, moves the page to that account and keeps quiet about the bet", async () => {
    const n = network();
    show(n.chain);
    await n.read("a");
    press(/Bet YES/);
    await n.give("position 13 of a", has());
    await n.give("fund a");
    n.asked();
    openLink(new URL(accountLink(b)).hash);
    expect(n.asked()).toEqual(readsOf("b"));
    await n.read("b");
    expect(said()).toBe("Placing the bet…");
    await n.give(`bet 13 Yes ${BET} from a`, "t-bet");
    expect(said()).toBe("");
    expect(n.asked()).toEqual(["market 13", "position 13 of b"]);
    expect(keptAccount()!.publicKey()).toBe(a.publicKey());
  });

  it("clears what was said, even if it is the same account, and any other link doesn't", async () => {
    const n = network();
    show(n.chain);
    await n.read("a");
    press(/Bet YES/);
    await n.give("position 13 of a", has());
    await n.give("fund a");
    await n.give(`bet 13 Yes ${BET} from a`, "t-bet");
    await n.give("market 13", pools(BET));
    await n.give("position 13 of a", has(BET));
    n.asked();
    openLink("#rules");
    expect(said()).toBe("You bet 10 XLM on YES. See it on testnet");
    openLink(new URL(accountLink(a)).hash);
    expect(said()).toBe("You have 10 XLM on YES.");
    expect(n.asked()).toEqual([]);
  });

  it("does nothing any more once the section is gone", () => {
    const n = network();
    show(n.chain).unmount();
    window.localStorage.clear();
    n.asked();
    openLink(new URL(accountLink(b)).hash);
    expect(n.asked()).toEqual([]);
    expect(keptAccount()).toBeUndefined();
  });
});

describe("the pools", () => {
  beforeEach(() => {
    keepAccount(a);
    vi.useFakeTimers();
  });

  it("aren't replaced by an older answer that comes late", async () => {
    const n = network();
    show(n.chain);
    press(/Bet YES/);
    await n.give("position 13 of a", has(), true);
    await n.give("fund a");
    await n.give(`bet 13 Yes ${BET} from a`, "t-bet");
    await n.give("market 13", pools(BET), true);
    await n.give("position 13 of a", has(BET), true);
    expect(row("First print").getByRole("img").getAttribute("aria-label")).toBe("YES 55%, NO 45%");
    // The page's first read, from before the bet. It is still the newest one of the other market.
    await n.read("a");
    expect(row("First print").getByRole("img").getAttribute("aria-label")).toBe("YES 55%, NO 45%");
    expect(row("First revision").getByRole("img").getAttribute("aria-label")).toBe(
      "YES 50%, NO 50%",
    );
  });

  it("stay as they were when a later read fails, and the page says so until one works", async () => {
    onScreen(0, 500);
    const n = network();
    show(n.chain);
    await n.read("a", undefined, has(BET));
    await act(() => vi.advanceTimersByTimeAsync(12_000));
    await n.lose("market 13", lost);
    await n.lose("market 14", lost);
    expect(said()).toBe("You have 10 XLM on YES. The contract couldn’t be read just now.");
    expect(row("First print").getByRole("img").getAttribute("aria-label")).toBe("YES 50%, NO 50%");
    n.asked();
    await act(() => vi.advanceTimersByTimeAsync(12_000));
    expect(n.asked()).toEqual(readsOf("a"));
    // The answers to the failed read's other half are still on their way: these are the newer ones.
    for (const id of [13, 14]) {
      await n.give(`market ${id}`, pools(BET), true);
      await n.give(`position ${id} of a`, has(BET), true);
    }
    expect(said()).toBe("You have 10 XLM on YES.");
    expect(row("First print").getByRole("img").getAttribute("aria-label")).toBe("YES 55%, NO 45%");
  });

  it("are read again only while the section can be seen, and never once it is gone", async () => {
    const rect = onScreen(900, 1_400);
    const n = network();
    const { unmount } = show(n.chain);
    await n.read("a");
    n.asked();
    const wait = async () => {
      await act(() => vi.advanceTimersByTimeAsync(12_000));
      return n.asked();
    };
    expect(window.innerHeight).toBeLessThan(900);
    expect(await wait()).toEqual([]);
    rect.mockReturnValue({ top: -500, bottom: 0 } as DOMRect);
    expect(await wait()).toEqual([]);
    rect.mockReturnValue({ top: -400, bottom: 100 } as DOMRect);
    const tab = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    expect(await wait()).toEqual([]);
    tab.mockReturnValue("visible");
    expect(await wait()).toEqual(readsOf("a"));
    await n.read("a");
    unmount();
    expect(await wait()).toEqual([]);
  });

  it("are read at once for the figure that is picked and then only for that one, and what was said stays with its market", async () => {
    onScreen(0, 500);
    const n = network();
    show(n.chain);
    await n.read("a");
    press(/Bet YES/);
    await n.give("position 13 of a", has());
    await n.give("fund a");
    await n.lose(`bet 13 Yes ${BET} from a`, new ContractCallError("bet", "BettingClosed"));
    await n.give("market 13", pools());
    await n.give("position 13 of a", has());
    n.asked();
    fireEvent.click(screen.getByRole("button", { name: "GDP growth, Jan 28" }));
    const growth = ["market 15", "position 15 of a", "market 16", "position 16 of a"];
    expect(n.asked()).toEqual(growth);
    expect(said()).toBe("");
    for (const call of growth) await n.give(call, call.startsWith("market") ? pools() : has());
    await act(() => vi.advanceTimersByTimeAsync(12_000));
    expect(n.asked()).toEqual(growth);
    fireEvent.click(screen.getByRole("button", { name: "Jobs, Jan 8" }));
    expect(n.asked()).toEqual(readsOf("a"));
    expect(said()).toBe("Betting on this market is closed.");
  });
});
