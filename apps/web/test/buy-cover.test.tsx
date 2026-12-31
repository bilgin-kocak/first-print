import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Offer, Outcome, Terms } from "@first-print/bindings/cover";
import { ContractCallError, FriendbotError, TransactionFailedError } from "@first-print/chain/tx";
import { COVER, runCover, type CoverAsk, type CoverRun } from "../src/buy-cover";
import { BuyCover, coverResult } from "../src/components/BuyCover";
import type { CoverChain } from "../src/cover-chain";
import { coverable } from "../src/covered";
import type { Deployment } from "../src/data";
import { deploymentOf } from "./builders";
import { live } from "./live";

const reports = coverable(live);
const askOn = (period: number, above: number): CoverAsk => {
  const report = reports.find((r) => r.period === period)!;
  return { report, question: report.questions.find((q) => q.above === above)! };
};
const JUNE = askOn(202506, 100);

/** A cover contract in memory. It works the outcome out from the terms, as the real one does. */
function fakeChain(ask: CoverAsk, over: (c: CoverChain) => Partial<CoverChain> = () => ({})) {
  const calls: string[] = [];
  let terms: Terms | undefined;
  let sold = 0n;
  let outcome: Outcome = { tag: "Open", values: undefined };
  let writerPaid = false;
  const covers = new Map<string, { amount: bigint; premium: bigint; paid: boolean }>();
  const none = { amount: 0n, premium: 0n, paid: false };
  const values = new Map(
    [ask.report.first, ...ask.report.later].map((v) => [v.label, BigInt(v.value)]),
  );
  const answer = (p: Terms["paid_on"]) =>
    p.tag === "Label" && values.get(p.values[0])! > terms!.threshold;
  const chain: CoverChain = {
    oracle: "CORACLE",
    token: "CTOKEN",
    ledgerTime: async () => 1_000,
    fund: async (pk) => void calls.push(`fund ${pk[0]}`),
    finalLabels: async () => [...values.keys()],
    open: async (_kp, t) => {
      terms = t;
      calls.push("open");
      return { id: 7n, tx: "t-open" };
    },
    buy: async (kp, _id, amount) => {
      const premium = (amount * terms!.price_bps) / 10_000n;
      sold += amount;
      covers.set(kp.publicKey(), { amount, premium, paid: false });
      calls.push("buy");
      return { amount: premium, tx: "t-buy" };
    },
    settle: async () => {
      if (sold < terms!.limit) throw new ContractCallError("settle", "SalesOpen");
      const changed = terms!.later.some((p) => answer(p) !== answer(terms!.paid_on));
      outcome = { tag: changed ? "Changed" : "Stood", values: undefined };
      calls.push("settle");
      return "t-settle";
    },
    payBuyer: async (_kp, _id, buyer) => {
      covers.get(buyer)!.paid = true;
      calls.push("pay buyer");
      return { amount: COVER, tx: "t-pay-buyer" };
    },
    payWriter: async () => {
      writerPaid = true;
      calls.push("pay writer");
      return { amount: 0n, tx: "t-pay-writer" };
    },
    offer: async () => ({ terms: terms!, sold, outcome, writer_paid: writerPaid }) as Offer,
    cover: async (_id, buyer) => covers.get(buyer) ?? none,
    sleep: async () => {},
  };
  Object.assign(chain, over({ ...chain }));
  return { chain, calls, terms: () => terms! };
}

const lost = () => new TransactionFailedError("buy", "h-lost", "NOT_FOUND");
/** Runs `work` once and loses its answer, as a network that drops a reply does. */
const losing = <A extends unknown[], T>(work: (...a: A) => Promise<T>) => {
  let first = true;
  return async (...a: A): Promise<T> => {
    const v = await work(...a);
    if (!first) return v;
    first = false;
    throw lost();
  };
};

beforeEach(() => void vi.spyOn(console, "warn").mockImplementation(() => {}));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("runCover", () => {
  it("offers cover at the price that history gives, sells it, and pays when the answer changed", async () => {
    const f = fakeChain(JUNE);
    const reported: CoverRun[] = [];
    const run = await runCover(f.chain, JUNE, (r) => reported.push(r));
    expect(run.error).toBeUndefined();
    expect(run.steps.every((s) => s.state === "done")).toBe(true);
    expect(f.terms()).toMatchObject({
      oracle: "CORACLE",
      token: "CTOKEN",
      series: "US_PAYEMS_CHG",
      period: 202506,
      threshold: 100n,
      scale: 0,
      cmp: { tag: "Gt" },
      paid_on: { tag: "Label", values: ["FIRST"] },
      later: [
        { tag: "Label", values: ["REV1"] },
        { tag: "Label", values: ["REV2"] },
      ],
      writer: run.writer,
      limit: COVER,
      price_bps: 3_300n,
    });
    expect(f.calls).toEqual([
      "fund G",
      "fund G",
      "open",
      "buy",
      "settle",
      "pay buyer",
      "pay writer",
    ]);
    expect(run).toMatchObject({
      id: 7n,
      premium: 330_000_000n,
      outcome: "Changed",
      paid: { you: COVER, writer: 330_000_000n },
    });
    expect(coverResult(run)).toEqual({
      is: "YES",
      stamp: "Answer changed",
      text: "The first figure, +147K, meant YES. A later one, +14K, means NO. You paid 33 XLM and the contract paid you 100.",
    });
    expect(reported[0]!.steps[0]!.state).toBe("doing");
  });

  it("leaves the price with the writer when the answer stood, and doesn't ask for a payment", async () => {
    const ask = askOn(202506, 150);
    const f = fakeChain(ask);
    const run = await runCover(f.chain, ask, () => {});
    expect(f.calls).not.toContain("pay buyer");
    expect(run.paid).toEqual({ you: 0n, writer: 1_500_000_000n });
    expect(coverResult(run)).toMatchObject({
      stamp: "Answer stood",
      text: "After +14K and −13K the answer is still NO, so your 50 XLM went to the seller.",
    });
  });

  it("gives the price back when a version is missing", async () => {
    const f = fakeChain(JUNE, (c) => ({
      offer: async () => ({
        ...(await c.offer(7n)),
        outcome: { tag: "Refund", values: undefined },
      }),
    }));
    const run = await runCover(f.chain, JUNE, () => {});
    expect(run.paid).toEqual({ you: 330_000_000n, writer: COVER });
    expect(coverResult(run)).toMatchObject({
      is: "VOID",
      text: "The oracle didn’t have every version, so you got your 33 XLM back.",
    });
  });

  it("buys, settles and pays once when each answer gets lost on the way", async () => {
    const f = fakeChain(JUNE, (c) => ({
      buy: losing(c.buy),
      settle: losing(c.settle),
      payBuyer: losing(c.payBuyer),
      payWriter: losing(c.payWriter),
    }));
    const run = await runCover(f.chain, JUNE, () => {});
    expect(run.error).toBeUndefined();
    expect(f.calls.filter((c) => !c.startsWith("fund"))).toEqual([
      "open",
      "buy",
      "settle",
      "pay buyer",
      "pay writer",
    ]);
    expect(run).toMatchObject({ premium: 330_000_000n, outcome: "Changed" });
  });

  it("goes on when somebody else has settled the offer or made the payments", async () => {
    const f = fakeChain(JUNE, (c) => ({
      // Theirs came first, once before ours was sent and once in the same ledger.
      settle: async (kp, id) => {
        await c.settle(kp, id);
        throw new ContractCallError("settle", "AlreadySettled");
      },
      payBuyer: async (kp, id, buyer) => {
        await c.payBuyer(kp, id, buyer);
        throw new TransactionFailedError("pay buyer", "h-second", "FAILED");
      },
      payWriter: async (kp, id) => {
        await c.payWriter(kp, id);
        throw new ContractCallError("pay writer", "NothingToPay");
      },
    }));
    const run = await runCover(f.chain, JUNE, () => {});
    expect(run.error).toBeUndefined();
    expect(run.paid).toEqual({ you: COVER, writer: 330_000_000n });
  });

  it("names the price also when the node that is asked hasn't seen the purchase", async () => {
    const f = fakeChain(JUNE, (c) => ({ buy: losing(c.buy) }));
    let asked = 0;
    const cover = f.chain.cover;
    f.chain.cover = async (id, buyer) =>
      asked++ === 1 ? { amount: 0n, premium: 0n, paid: false } : cover(id, buyer);
    expect((await runCover(f.chain, JUNE, () => {})).premium).toBe(330_000_000n);
  });

  it("takes no money on a figure that can still be challenged", async () => {
    const f = fakeChain(JUNE, () => ({ finalLabels: async () => ["FIRST", "REV1"] }));
    const run = await runCover(f.chain, JUNE, () => {});
    expect(run.error).toBe("one of these figures isn’t final on the oracle yet");
    expect(f.calls).toEqual([]);
  });

  it("opens again when another visitor took the number, and shows the failed try", async () => {
    let tries = 0;
    const f = fakeChain(JUNE, (c) => ({
      open: async (kp, t) => {
        if (tries++ === 0) throw new TransactionFailedError("open", "h-beaten", "FAILED");
        return c.open(kp, t);
      },
    }));
    const run = await runCover(f.chain, JUNE, () => {});
    expect(run.error).toBeUndefined();
    expect(run.steps.find((s) => s.id === "open")!.txs).toEqual([
      { label: "try 1 failed", hash: "h-beaten", lost: true },
      { label: "offer #7", hash: "t-open", lost: undefined },
    ]);
  });

  it("waits for a node that is behind", async () => {
    let early = 2;
    const f = fakeChain(JUNE, (c) => ({
      settle: async (kp, id) => {
        if (early-- > 0) throw new ContractCallError("settle", "SalesOpen");
        return c.settle(kp, id);
      },
    }));
    expect((await runCover(f.chain, JUNE, () => {})).outcome).toBe("Changed");
  });

  it("stops with a reason when an account can't be made, or no node shows the outcome", async () => {
    const none = fakeChain(JUNE, () => ({
      fund: async () => {
        throw new FriendbotError("busy");
      },
    }));
    const run = await runCover(none.chain, JUNE, () => {});
    expect(run.error).toMatch(/^friendbot/);
    expect(run.steps.map((s) => s.state)).toEqual(["failed", "todo", "todo", "todo", "todo"]);

    const blind = fakeChain(JUNE, (c) => ({
      offer: async () => ({ ...(await c.offer(7n)), outcome: { tag: "Open", values: undefined } }),
    }));
    expect((await runCover(blind.chain, JUNE, () => {})).error).toBe(
      "the network gave no clear answer",
    );
  });
});

describe("BuyCover", () => {
  const deployment = deploymentOf({ contracts: { cover: { id: "CCOVER", deploy_tx: "d" } } });
  const show = (ask: CoverAsk, d: Deployment = deployment, f = fakeChain(ask)) =>
    render(<BuyCover deployment={d} ask={ask} chainFor={() => f.chain} />);

  it("says what the cover costs and why, before anyone buys", () => {
    show(JUNE);
    expect(document.body.textContent).toContain(
      "You pay 33 XLM, because 33% of answers this close changed.",
    );
    expect(document.body.textContent).toContain("Test XLM only, worth nothing.");
  });

  it("runs the purchase, links each transaction, and offers another", async () => {
    show(JUNE);
    fireEvent.click(screen.getByRole("button", { name: "Buy cover on testnet" }));
    const card = await screen.findByRole("article", { name: "your cover 7" });
    await waitFor(() => expect(within(card).getByRole("status").textContent).toMatch(/changed/));
    const links = within(card)
      .getAllByRole("link")
      .map((a) => a.getAttribute("href"));
    for (const tx of ["t-open", "t-buy", "t-settle", "t-pay-buyer", "t-pay-writer"])
      expect(links.some((l) => l?.endsWith(`/tx/${tx}`))).toBe(true);
    expect(screen.getByRole("button", { name: "Buy cover again" })).toBeTruthy();
  });

  it("puts a finished run away when the visitor picks another question", async () => {
    const view = show(JUNE);
    const chainFor = () => fakeChain(JUNE).chain;
    fireEvent.click(screen.getByRole("button", { name: "Buy cover on testnet" }));
    await screen.findByRole("article", { name: "your cover 7" });
    const other = { ...JUNE, question: { ...JUNE.question, above: JUNE.question.above + 50 } };
    const show2 = (ask: CoverAsk) =>
      view.rerender(<BuyCover deployment={deployment} ask={ask} chainFor={chainFor} />);
    show2(other);
    expect(screen.queryByRole("article")).toBeNull();
    expect(screen.getByRole("button", { name: /Buy cover on testnet|Buying…/ })).toBeTruthy();
    show2(JUNE);
    expect(screen.getByRole("article", { name: "your cover 7" })).toBeTruthy();
  });

  it("says that only test money was involved when a run stops", async () => {
    show(
      JUNE,
      deployment,
      fakeChain(JUNE, () => ({
        fund: async () => {
          throw new FriendbotError("busy");
        },
      })),
    );
    fireEvent.click(screen.getByRole("button", { name: "Buy cover on testnet" }));
    expect(await screen.findByText(/The run stopped: friendbot/)).toBeTruthy();
  });

  it("isn't there on a deployment without the contract", () => {
    show(JUNE, deploymentOf());
    expect(document.querySelector("#cover")).toBeNull();
  });
});
