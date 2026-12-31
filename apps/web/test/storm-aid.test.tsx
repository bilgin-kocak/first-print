/** Storm aid, the demo that the page opens with: the storms, a run on testnet, and what it shows. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Aid, Outcome } from "@first-print/bindings/aid";
import { ContractCallError, FriendbotError, TransactionFailedError } from "@first-print/chain/tx";
import { pdfToPages } from "@first-print/core/extract";
import { FAMILIES, daysBetween, reaches, share, storms, type Plan } from "../src/aid";
import type { AidChain, Coin } from "../src/aid-chain";
import { StormAid, aidResult } from "../src/components/StormAid";
import { runAid, type AidAsk } from "../src/send-aid";
import { deploymentOf } from "./builders";
import { ROOT } from "./helpers";
import { live } from "./live";

const USDC = 10_000_000n;
const recorded = storms(live);
const [patricia, melissa] = recorded as [(typeof recorded)[0], (typeof recorded)[0]];
const deployment = deploymentOf({
  contracts: { aid: { id: "CAID", deploy_tx: "d" } },
  vintages: live.vintages,
});

type Terms = Aid["terms"];

/** An aid contract in memory. It works each part out from the terms, as the real one does. */
function fakeChain({ storm }: Pick<AidAsk, "storm">, over: (c: AidChain) => Partial<AidChain>) {
  const calls: string[] = [];
  let terms: Terms | undefined;
  let outcomes: Outcome[] = [];
  let bought: Coin | undefined;
  const held = new Map<string, bigint>();
  const chain: AidChain = {
    oracle: "CORACLE",
    tokens: { USDC: "CUSDC", XLM: "CXLM" },
    ledgerTime: async () => 1_000,
    finalLabels: async () => ["UPDATE", "REPORT"],
    fund: async () => void calls.push("fund"),
    prepare: async (_kp, people, coin, total) => {
      calls.push(`prepare ${people.length} accounts and ${total / USDC} ${coin}`);
      for (const p of people) held.set(p.publicKey(), 0n);
      bought = coin;
      return `t-${coin}`;
    },
    open: async (_kp, t) => {
      calls.push("open");
      terms = t;
      outcomes = t.parts.map(() => ({ tag: "Waiting", values: undefined }));
      return { id: 7n, tx: "t-open" };
    },
    pay: async () => {
      if (outcomes.every((o) => o.tag !== "Waiting"))
        throw new ContractCallError("pay", "NothingLeft");
      calls.push("pay");
      outcomes = terms!.parts.map(({ on, threshold, amount }) => {
        const doc = on[0]!.tag === "FirstPrint" ? storm.first : storm.final;
        if (BigInt(doc.value) > threshold) return { tag: "Returned", values: undefined };
        for (const a of terms!.people) held.set(a, held.get(a)! + amount);
        return { tag: "Paid", values: undefined };
      });
      return { outcomes, tx: "t-pay" };
    },
    outcomes: async () => outcomes,
    received: async (coin, accounts) =>
      accounts.map((a) => (coin === bought ? held.get(a) : undefined)),
    fee: async () => 39_709n,
    sleep: async () => {},
  };
  Object.assign(chain, over({ ...chain }));
  return { chain, calls, terms: () => terms! };
}

const play = async (ask: AidAsk, over: (c: AidChain) => Partial<AidChain> = () => ({})) => {
  const f = fakeChain(ask, over);
  const run = await runAid(f.chain, ask, () => {});
  return { ...f, run };
};
const both = (storm = patricia): AidAsk => ({ storm, plan: "both" });
const failed = () => new TransactionFailedError("open", "h-beaten", "FAILED");

/** Does `work` once and loses its answer, as a network that drops a reply does. */
const losing = <A extends unknown[], T>(work: (...a: A) => Promise<T>) => {
  let first = true;
  return async (...a: A): Promise<T> => {
    const v = await work(...a);
    if (!first) return v;
    first = false;
    throw new TransactionFailedError("call", "h-lost", "NOT_FOUND");
  };
};
/** Fails once and works from then on. */
const later = <A extends unknown[], T>(e: Error, work: (...a: A) => Promise<T>) => {
  let first = true;
  return async (...a: A): Promise<T> => {
    if (!first) return work(...a);
    first = false;
    throw e;
  };
};

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(Element.prototype, "scrollIntoView");
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the storms", () => {
  it("are those whose two figures the deployment has recorded, on either side of the bond's line", () => {
    expect(recorded.map((s) => [s.name, s.year, s.first.value, s.final.value])).toEqual([
      ["Patricia", 2015, "920", "932"],
      ["Melissa", 2025, "892", "897"],
    ]);
    expect(recorded.map((s) => [reaches(s, "first"), reaches(s, "final")])).toEqual([
      [true, false],
      [true, true],
    ]);
    const half = { ...live, vintages: live.vintages.filter((v) => v.label !== "REPORT") };
    expect(storms(half)).toEqual([]);
    expect(storms(undefined)).toEqual([]);
  });

  it("have the day on which the final report first came out", async () => {
    expect(recorded.map((s) => daysBetween(s.first.released_at, s.reported))).toEqual([101, 120]);
    const pdf = readFileSync(join(ROOT, "fixtures/storms", melissa.final.file));
    const [cover] = await pdfToPages(new Uint8Array(pdf));
    expect(cover!.replace(/\s+/g, " ")).toContain("Original report dated 25 February 2026");
  });

  it("leave the same money to each family, however it is split", () => {
    const plans: Plan[] = ["first", "both", "final"];
    expect(plans.map((p) => share(p) / USDC)).toEqual([20n, 10n, 20n]);
  });
});

describe("runAid", () => {
  it("pays every family half on the first figure and sends the rest back after the final one", async () => {
    const { run, calls, terms } = await play(both());
    expect(run.error).toBeUndefined();
    expect(calls).toEqual(["fund", "prepare 10 accounts and 200 USDC", "open", "pay"]);
    expect(terms()).toMatchObject({
      oracle: "CORACLE",
      token: "CUSDC",
      series: "NHC_LANDFALL_MB",
      period: 2015220,
      cmp: { tag: "Lte" },
      scale: 0,
      parts: [
        { on: [{ tag: "FirstPrint" }], threshold: 920n, amount: 10n * USDC },
        { on: [{ tag: "Label", values: ["REPORT"] }], threshold: 920n, amount: 10n * USDC },
      ],
      people: run.families,
      fund: run.fund,
      fallback_at: 4_600n,
    });
    expect(new Set(run.families).size).toBe(FAMILIES);
    expect(run).toMatchObject({
      coin: "USDC",
      id: 7n,
      decided: { first: "Paid", final: "Returned" },
      holds: Array(FAMILIES).fill(10n * USDC),
      fee: 39_709n,
    });
    expect(run.steps.map((s) => [s.state, ...s.txs.map((t) => t.hash)])).toEqual([
      ["done", "t-USDC"],
      ["done", "t-open"],
      ["done", "t-pay"],
    ]);
    expect(aidResult({ ...run, seconds: 21 })).toBe(
      "Each family got 10\u00a0USDC, 21 seconds after your click. The final number is 932 mb, so the other 100\u00a0USDC went back to the fund. Nobody has to return anything.",
    );
  });

  it("pays all of it or nothing when one figure decides", async () => {
    const first = (await play({ storm: patricia, plan: "first" })).run;
    expect(first.decided).toEqual({ first: "Paid" });
    expect(aidResult({ ...first, seconds: 21 })).toBe(
      "Each family got 20\u00a0USDC, 21 seconds after your click.",
    );
    const final = (await play({ storm: patricia, plan: "final" })).run;
    expect(final.decided).toEqual({ final: "Returned" });
    expect(final.holds).toEqual(Array(FAMILIES).fill(0n));
    expect(aidResult(final)).toBe(
      "The final number is 932 mb, so the 200\u00a0USDC went back to the fund and the families got nothing.",
    );
    expect((await play(both(melissa))).run.holds).toEqual(Array(FAMILIES).fill(20n * USDC));
  });

  it("goes on with test XLM when nobody sells test USDC", async () => {
    const { run, calls, terms } = await play(both(), (c) => ({
      prepare: async (kp, people, coin, total) => {
        if (coin === "USDC") throw new TransactionFailedError("prepare", "h", "FAILED");
        return c.prepare(kp, people, coin, total);
      },
    }));
    expect(calls).toEqual(["fund", "prepare 10 accounts and 200 XLM", "open", "pay"]);
    expect(terms().token).toBe("CXLM");
    expect(run.coin).toBe("XLM");
    expect(aidResult(run)).toContain("Each family got 10\u00a0XLM");
  });

  it("does nothing twice when an answer gets lost", async () => {
    const { run, calls } = await play(both(), (c) => ({
      prepare: losing(c.prepare),
      pay: losing(c.pay),
    }));
    expect(run.error).toBeUndefined();
    expect(calls).toEqual(["fund", "prepare 10 accounts and 200 USDC", "open", "pay"]);
    expect(run.decided).toEqual({ first: "Paid", final: "Returned" });
    // Its hash went with the answer, so there is nothing to link to and no fee to read.
    expect(run.steps.map((s) => s.txs.length)).toEqual([0, 1, 0]);
    expect(run.fee).toBeUndefined();
  });

  it("tries again for a number that another visitor got, and with a node that is behind", async () => {
    const { run } = await play(both(), (c) => ({
      open: later(failed(), later(new ContractCallError("open", "TrustlineMissingError"), c.open)),
      pay: later(new ContractCallError("pay", "AidUnknown"), c.pay),
    }));
    expect(run.error).toBeUndefined();
    expect(run.steps[1]!.txs).toEqual([
      { label: "try 1 failed", hash: "h-beaten", lost: true },
      { label: "aid #7", hash: "t-open" },
    ]);
  });

  it("waits for a node that shows the payment, and goes without one", async () => {
    const reads = [[undefined], Array(FAMILIES).fill(0n)] as Array<Array<bigint | undefined>>;
    const slow = await play(both(), (c) => ({
      received: async (...a) => (a[0] === "USDC" ? (reads.shift() ?? c.received(...a)) : []),
    }));
    expect(slow.run.holds).toEqual(Array(FAMILIES).fill(10n * USDC));

    const blind = await play(both(), () => ({
      received: async () => Promise.reject(new Error("offline")),
      fee: async () => Promise.reject(new Error("offline")),
    }));
    expect(blind.run.error).toBeUndefined();
    expect(blind.run.decided).toEqual({ first: "Paid", final: "Returned" });
    expect(blind.run).toMatchObject({ holds: undefined, fee: undefined });
  });

  it("stops before any payment while a figure can still be challenged", async () => {
    const over = () => ({ finalLabels: async () => ["UPDATE"] });
    const { run, calls } = await play(both(), over);
    expect(run.error).toBe("one of these figures isn’t final on the oracle yet");
    expect(calls).toEqual(["fund"]);
    expect((await play({ storm: patricia, plan: "first" }, over)).run.error).toBeUndefined();
  });

  it("says what stopped it, and leaves the later steps waiting", async () => {
    const { run } = await play(both(), () => ({
      fund: async () => Promise.reject(new FriendbotError("GX")),
    }));
    expect(run.error).toContain("friendbot");
    expect(run.steps.map((s) => s.state)).toEqual(["failed", "todo", "todo"]);
    expect(aidResult(run)).toBeUndefined();
  });
});

describe("StormAid", () => {
  const show = (over: (c: AidChain) => Partial<AidChain> = () => ({})) =>
    render(
      <StormAid deployment={deployment} chainFor={() => fakeChain({ storm: patricia }, over).chain}>
        <p>words</p>
      </StormAid>,
    );
  const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
  const texts = (selector: string) =>
    [...document.querySelectorAll(selector)].map((e) => e.textContent.replaceAll("\u00a0", " "));
  const homes = () => within(screen.getByRole("list", { name: "The families’ accounts" }));

  it("shows both figures and what each one means for the money, before anything is sent", () => {
    show();
    expect(screen.getByText("How strong was Hurricane Patricia at landfall?")).toBeTruthy();
    expect(texts(".print-value")).toEqual(["920 mb", "932 mb"]);
    expect(texts(".prints-line")).toEqual(["101 days"]);
    expect(texts(".print .stamp")).toEqual(["Pays 10 USDC each", "Pays nothing"]);
    expect(homes().getAllByRole("listitem")).toHaveLength(10);
    expect(homes().queryAllByRole("link")).toEqual([]);
    expect(screen.getByText(/attested-only/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Ask the oracle" }).getAttribute("href")).toBe(
      "#ask=NHC_LANDFALL_MB/2015220",
    );
  });

  it("changes the rule and the outcome with the visitor's choice", () => {
    show();
    press("First number");
    expect(texts(".print .stamp")).toEqual(["Pays 20 USDC each", "Not used"]);
    expect(texts(".aid-rule")[0]).toContain("The final one changes nothing");
    press("Final number");
    expect(texts(".print .stamp")).toEqual(["Not used", "Pays nothing"]);
    press("Melissa, 2025");
    expect(texts(".print-value")).toEqual(["892 mb", "897 mb"]);
    expect(texts(".print .stamp")).toEqual(["Not used", "Pays 20 USDC each"]);
  });

  it("sends the aid at one press, shows what each family holds, and forgets it with another choice", async () => {
    show();
    press("Send storm aid on testnet");
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });
    expect(screen.getByRole("button", { name: "Sending…" }).getAttribute("aria-disabled")).toBe(
      "true",
    );
    press("Melissa, 2025");
    expect(texts(".print-value")).toEqual(["920 mb", "932 mb"]);

    await waitFor(() => expect(texts(".aid-result")[0]).toContain("Each family got 10 USDC"));
    await waitFor(() => expect(texts(".aid-result")[0]).toContain("0.004 XLM in network fees"));
    expect(texts(".print .stamp")).toEqual(["Paid 10 USDC each", "100 USDC went back"]);
    expect(homes().getAllByRole("link", { name: /^10.USDC$/ })).toHaveLength(10);
    expect(document.querySelectorAll(".home-first.is-paid")).toHaveLength(10);
    expect(document.querySelectorAll(".home-final.is-back")).toHaveLength(10);
    expect(screen.getByRole("link", { name: "payment" }).getAttribute("href")).toContain("t-pay");

    press("Melissa, 2025");
    expect(texts(".aid-result")).toEqual([""]);
    expect(homes().queryAllByRole("link")).toEqual([]);
    expect(screen.getByRole("button", { name: "Send storm aid on testnet" })).toBeTruthy();
  });

  it("says why a run stopped, and lets the visitor send it again", async () => {
    show(() => ({ open: async () => Promise.reject(new ContractCallError("open", "Bad")) }));
    press("Send storm aid on testnet");
    await waitFor(() =>
      expect(texts(".aid-result")[0]).toContain(
        "The run stopped: the contract answered Bad. Only test money was involved.",
      ),
    );
    expect(screen.getByRole("button", { name: "Send it again" })).toBeTruthy();
  });

  it("offers no payment without the contract, and only its words without a storm", () => {
    render(
      <StormAid deployment={deploymentOf({ vintages: live.vintages })}>
        <p>words</p>
      </StormAid>,
    );
    expect(screen.queryByRole("button", { name: /Send/ })).toBeNull();
    expect(texts(".print-value")).toHaveLength(2);
    cleanup();
    render(
      <StormAid>
        <p>words</p>
      </StormAid>,
    );
    expect(document.querySelector("#aid")).toBeNull();
    expect(screen.getByText("words")).toBeTruthy();
  });
});
