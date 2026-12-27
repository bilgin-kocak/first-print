import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Keypair } from "@stellar/stellar-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Cover, Offer, Outcome } from "@first-print/bindings/cover";
import type { CoverRecord } from "@first-print/chain/records";
import { ContractCallError, TransactionFailedError } from "@first-print/chain/tx";
import { COVER } from "../src/buy-cover";
import { useStanding } from "../src/standing-cover";
import { StandingCover, holdingOf } from "../src/components/StandingCover";
import type { CoverChain } from "../src/cover-chain";
import { standing } from "../src/covered";
import type { Deployment } from "../src/data";
import { accountLink, keepAccount, openAccount, useTestAccount } from "../src/test-account";
import { noAccount } from "./helpers";
import { live } from "./live";

const CLOSE = Date.UTC(2027, 0, 8, 13, 29) / 1000;
const REVISED = CLOSE + 60;
const record = {
  name: "november-2026-jobs",
  id: 1,
  question: "Did the US add jobs in November 2026?",
  series: "US_PAYEMS_CHG",
  period: 202611,
  cmp: "Gt",
  threshold: "0",
  scale: 0,
  paid_on: "Label(FIRST)",
  later: ["Label(REV1)", "Label(REV2)"],
  writer: "bettor-no",
  limit: "30000000000",
  price_bps: 5000,
  sales_close_at: CLOSE,
  bought: [],
  paid: [],
} as unknown as CoverRecord;
const figure = (label: string, value: string, released: string) => ({
  ...live.vintages.find((v) => v.series === "US_PAYEMS_CHG")!,
  period: 202611,
  label,
  value,
  released_at: Date.parse(released) / 1000,
});
const FIRST = figure("FIRST", "-6", "2026-12-04T13:30:00Z");
const with_ = (covers: CoverRecord[], ...vintages: Deployment["vintages"]): Deployment => ({
  ...live,
  covers,
  vintages: [...live.vintages, ...vintages],
});
const deployment = with_([record], FIRST);

/** The offer in memory, and what its buyers have. */
function fakeChain(over: (c: CoverChain) => Partial<CoverChain> = () => ({})) {
  const calls: string[] = [];
  const covers = new Map<string, Cover>();
  let sold = 0n;
  const state: { outcome: Outcome["tag"]; answer?: "Changed" | "Stood" | "Refund" } = {
    outcome: "Open",
  };
  const none: Cover = { amount: 0n, premium: 0n, paid: false };
  const chain = {
    fund: async () => void calls.push("fund"),
    offer: async () =>
      ({ sold, outcome: { tag: state.outcome, values: undefined } }) as unknown as Offer,
    cover: async (_id: bigint, pk: string) => ({ ...(covers.get(pk) ?? none) }),
    buy: async (kp: Keypair, id: bigint, amount: bigint) => {
      const had = covers.get(kp.publicKey()) ?? none;
      const premium = amount / 2n;
      covers.set(kp.publicKey(), {
        amount: had.amount + amount,
        premium: had.premium + premium,
        paid: false,
      });
      sold += amount;
      calls.push(`buy ${id}`);
      return { amount: premium, tx: "t-buy" };
    },
    settle: async () => {
      if (!state.answer) throw new ContractCallError("settle", "NotFinalYet");
      state.outcome = state.answer;
      calls.push("settle");
      return "t-settle";
    },
    payBuyer: async (_kp: Keypair, _id: bigint, buyer: string) => {
      const c = covers.get(buyer)!;
      c.paid = true;
      calls.push("pay buyer");
      return { amount: state.outcome === "Changed" ? c.amount : c.premium, tx: "t-pay" };
    },
    sleep: async () => {},
  } as unknown as CoverChain;
  Object.assign(chain, over({ ...chain }));
  return { chain, calls, state, sell: (n: bigint) => void (sold += n) };
}

const offer = standing(deployment)!;
const onSoldOut = vi.fn<(soldOut: boolean) => void>();
const show = (chain: CoverChain, now = CLOSE - 86_400 * 3, d = deployment) => {
  const chainFor = () => chain;
  const at = (now: number) => (
    <StandingCover
      deployment={d}
      standing={standing(d)!}
      onSoldOut={onSoldOut}
      now={now}
      chainFor={chainFor}
    />
  );
  const view = render(at(now));
  return { at: (now: number) => view.rerender(at(now)) };
};
const text = () => document.querySelector("#cover-next")!.textContent;
const status = () => screen.getByRole("status").textContent.trim();
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const BUY = "Buy 100 XLM of cover for 50 XLM";

beforeEach(() => {
  noAccount();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("standing", () => {
  it("finds the offer that waits for revisions, with what Kalshi paid and the history", () => {
    expect(offer).toMatchObject({
      record: { name: "november-2026-jobs" },
      first: { label: "FIRST", value: -6 },
      question: { above: 0, paid: "NO", far: "6,000 jobs", bucket: { changed: 27, asked: 54 } },
      revisions: [
        { label: "REV1", releasedAt: "2027-01-08T13:30:00Z" },
        { label: "REV2", releasedAt: "2027-02-05T13:30:00Z" },
      ],
    });
  });

  it("asks the price that the history gives", () => {
    const { changed, asked } = offer.question.bucket;
    expect(record.price_bps).toBe(Math.round((changed / asked) * 100) * 100);
  });

  it.each([
    ["no offer", []],
    ["an offer whose figures are out for long", [{ ...record, period: 202506 }]],
    ["one on a line that Kalshi didn't ask about", [{ ...record, threshold: "1" }]],
    ["one that takes a figure the schedule doesn't have", [{ ...record, later: ["Label(BENCH)"] }]],
  ])("leaves out %s", (_, covers) => {
    expect(standing(with_(covers, FIRST))).toBeUndefined();
  });

  it("leaves it out while the first figure isn't on the oracle", () => {
    expect(standing(with_([record]))).toBeUndefined();
  });
});

describe("StandingCover", () => {
  it("says what was paid, when it can change, what it costs and who vouches for the figures", async () => {
    const { chain } = fakeChain();
    show(chain);
    expect(screen.getByRole("heading").textContent).toBe("Did the US add jobs in November 2026?");
    await waitFor(() => expect(text()).toContain("Nobody has bought any yet."));
    for (const said of [
      "The first figure was −6K, so Kalshi paid NO.",
      "The US revises it on Jan 8 and again on Feb 5. If either figure says YES, a contract pays you 100 XLM.",
      "Sales close in 3 days Jan 8, 2027, 13:29 UTC, a minute before the first revision.",
      "Why it costs 50 XLM 27 of 54 answers this close to the line changed after Kalshi had paid them. That is history and no forecast.",
      "We paid 3,000 XLM into the contract before the first sale.",
      "Jobs figures are attested-only The labor bureau posts no hash. 2 of our 3 keys must sign each figure",
      "Then anyone can challenge it for 60 minutes before it counts.",
    ])
      expect(text()).toContain(said);
    expect(status()).toContain("Test XLM only, worth nothing. You don’t need a wallet");
  });

  it("sells to a new account that the browser keeps, and says when to come back", async () => {
    const f = fakeChain();
    show(f.chain);
    click(BUY);
    await waitFor(() =>
      expect(status()).toBe(
        "You have 100 XLM of cover for 50 XLM. Come back after Jan 8 to see if it pays. See it on testnet",
      ),
    );
    expect(f.calls).toEqual(["fund", "buy 1"]);
    expect(text()).toContain("So far 100 XLM of cover is sold, our own tests included.");
    const kp = openAccount()!;
    expect((await f.chain.cover(1n, kp.publicKey())).amount).toBe(COVER);
    expect(screen.getByRole("link", { name: "the link to it" }).getAttribute("href")).toBe(
      accountLink(kp, "cover-next"),
    );

    click(BUY);
    await waitFor(() => expect(status()).toContain("You have 200 XLM of cover for 100 XLM."));
  });

  it("doesn't buy twice when the answer to a purchase gets lost", async () => {
    const f = fakeChain((c) => ({
      buy: async (...a) => {
        await c.buy(...a);
        throw new TransactionFailedError("buy", "h-lost", "NOT_FOUND");
      },
    }));
    show(f.chain);
    click(BUY);
    await waitFor(() => expect(status()).toMatch(/^You have 100 XLM of cover for 50 XLM\./));
    expect(f.calls).toEqual(["fund", "buy 1"]);
  });

  it("settles when anyone asks, and pays the buyer when a later figure changed the answer", async () => {
    const f = fakeChain();
    const kp = Keypair.random();
    keepAccount(kp);
    await f.chain.buy(kp, 1n, COVER);
    const page = show(f.chain);
    await waitFor(() => expect(status()).toContain("You have 100 XLM"));
    page.at(CLOSE);
    expect(text()).toContain("Sales are closed");
    expect(screen.queryByRole("button", { name: /Settle|Buy/ })).toBeNull();
    page.at(REVISED);
    click("Settle it, as anyone can");
    await waitFor(() =>
      expect(status()).toContain("Not yet. The oracle doesn’t have the final figures it takes."),
    );
    f.state.answer = "Changed";
    click("Settle it, as anyone can");
    await waitFor(() => expect(status()).toContain("You had 100 XLM of cover for 50 XLM, and"));
    click("Collect 100 XLM");
    await waitFor(() =>
      expect(status()).toContain("The answer changed, and the contract paid you 100 XLM."),
    );
    expect(screen.queryByRole("button", { name: /Collect|Settle|Buy/ })).toBeNull();
  });

  it("stops selling once a figure has changed the answer", async () => {
    const early = fakeChain();
    early.state.outcome = "Changed";
    show(early.chain);
    await waitFor(() => expect(screen.queryByRole("button", { name: BUY })).toBeNull());
    expect(onSoldOut).toHaveBeenLastCalledWith(false);
  });

  it("says when all of it is sold, and has nothing to press until a revision is out", async () => {
    const full = fakeChain();
    full.sell(BigInt(record.limit) - 1n);
    const page = show(full.chain);
    await waitFor(() =>
      expect(text()).toContain(
        "All of this cover is sold The first revision comes on Jan 8. If the answer changes then, it pays then.",
      ),
    );
    expect(screen.queryByRole("button")).toBeNull();
    expect(onSoldOut).toHaveBeenLastCalledWith(true);
    page.at(REVISED);
    expect(screen.getByRole("button", { name: "Settle it, as anyone can" })).toBeTruthy();
  });

  it("names the next revision to a buyer who comes back between the two", async () => {
    const f = fakeChain();
    const kp = Keypair.random();
    keepAccount(kp);
    await f.chain.buy(kp, 1n, COVER);
    const page = show(f.chain, REVISED);
    await waitFor(() => expect(status()).toContain("Come back after Feb 5 to see if it pays."));
    page.at(REVISED + 86_400 * 90);
    expect(status()).toContain("Come back after Feb 5 to see if it pays.");
  });

  it("uses one account for the whole page when the browser stores nothing", async () => {
    const blocked = () => {
      throw new DOMException("blocked", "SecurityError");
    };
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(blocked);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(blocked);
    const f = fakeChain();
    const buyers = new Set<string>();
    const chain = {
      ...f.chain,
      buy: async (kp: Keypair, id: bigint, n: bigint) => {
        buyers.add(kp.publicKey());
        return f.chain.buy(kp, id, n);
      },
    };
    function Part({ name }: { name: string }) {
      const { buy } = useStanding(chain, 1, useTestAccount(), { current: null });
      return <button onClick={buy}>{name}</button>;
    }
    render(
      <>
        <Part name="one" />
        <Part name="two" />
      </>,
    );
    click("one");
    click("two");
    await waitFor(() => expect(f.calls.filter((c) => c === "buy 1")).toHaveLength(2));
    expect(buyers.size).toBe(1);
  });

  it("tells the later figures once they are on the oracle", () => {
    const out = with_([record], FIRST, figure("REV1", "12", "2027-01-08T13:30:00Z"));
    show(fakeChain().chain, CLOSE + 600, out);
    expect(text()).toContain("Since then the US has published +12K (YES).");
  });

  it("says when the contract can't be read", async () => {
    const { chain } = fakeChain(() => ({ offer: () => Promise.reject(new Error("offline")) }));
    show(chain);
    await waitFor(() => expect(status()).toContain("The contract couldn’t be read just now."));
    expect(text()).not.toContain("Nobody has bought any yet.");
  });
});

describe("holdingOf", () => {
  const said = (tag: Outcome["tag"], paid = false) =>
    holdingOf(
      {
        offer: { outcome: { tag, values: undefined } } as unknown as Offer,
        mine: { amount: COVER, premium: COVER / 2n, paid },
      },
      "Jan 8",
    );
  it.each([
    [
      "Stood",
      false,
      "You had 100 XLM of cover for 50 XLM. The answer stood, so the price went to the writer.",
    ],
    [
      "Refund",
      false,
      "You had 100 XLM of cover for 50 XLM. A figure is missing, so you get the price back.",
    ],
    ["Refund", true, "A figure was missing, and you have your 50 XLM back."],
  ] as const)("%s, paid: %s", (tag, paid, text) => {
    expect(said(tag, paid)).toBe(text);
  });
  it("has nothing to say to an account without cover", () => {
    expect(holdingOf({ mine: { amount: 0n, premium: 0n, paid: false } }, "")).toBe("");
  });
});
