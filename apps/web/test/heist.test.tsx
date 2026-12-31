/** Robbing a contract with the published keys: the run on testnet, and the part of the page. */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Outcome, Terms } from "@first-print/bindings/aid";
import { ContractCallError, FriendbotError } from "@first-print/chain/tx";
import { Keys } from "../src/components/Keys";
import type { OpenOracle } from "../src/data";
import { HOTTEST, LOOT, TRIGGER, newHeist, rob, someDay } from "../src/heist";
import type { HeistChain } from "../src/heist-chain";
import { deploymentOf } from "./builders";
import { later, losing } from "./helpers";

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const unlocked = (tag: Outcome["tag"]): Outcome[] => [{ tag, values: undefined }];

/**
 * The oracle, the witness and the contracts that ask them, in memory. The witness has nothing from
 * GitHub for a number that somebody made up.
 */
function fakeChain(over: (c: HeistChain) => Partial<HeistChain> = () => ({})) {
  const calls: string[] = [];
  const oracle = new Map<number, bigint>();
  const aids: Array<{ terms: Terms; outcomes: Outcome[] }> = [];
  const chain: HeistChain = {
    oracle: "COPEN",
    witness: "CWITNESS",
    token: "CXLM",
    ledgerTime: async () => 1_000,
    fund: async () => void calls.push("fund"),
    isFree: async (day) => !oracle.has(day),
    lie: async (kp, day, tenths) => {
      calls.push(`lie ${tenths}`);
      oracle.set(day, tenths);
      return `t-lie-${kp.publicKey()}`;
    },
    open: async (kp, terms) => {
      expect(kp.publicKey()).toBe(terms.fund);
      calls.push(`open ${terms.oracle}`);
      aids.push({ terms, outcomes: unlocked("Waiting") });
      return { id: BigInt(aids.length - 1), tx: `t-open-${aids.length}` };
    },
    pay: async (kp, id) => {
      const aid = aids[Number(id)]!;
      if (aid.outcomes[0]!.tag !== "Waiting") throw new ContractCallError("pay", "NothingLeft");
      const said = aid.terms.oracle === "COPEN" ? oracle.get(aid.terms.period) : undefined;
      if (said === undefined) throw new ContractCallError("pay", "NotFinalYet");
      expect(aid.terms.people).toEqual([kp.publicKey()]);
      calls.push(`pay ${id}`);
      aid.outcomes = unlocked(said >= aid.terms.parts[0]!.threshold ? "Paid" : "Returned");
      return { outcomes: aid.outcomes, tx: "t-pay" };
    },
    outcomes: async (id) => aids[Number(id)]!.outcomes,
    refused: async (_kp, id, day) => {
      expect(aids[Number(id)]!.terms).toMatchObject({ oracle: "CWITNESS", period: day });
      calls.push(`refused ${id}`);
      return { code: "NotFinalYet", tx: "t-refused" };
    },
    sleep: async () => {},
  };
  Object.assign(chain, over({ ...chain }));
  return { chain, calls, aids, oracle };
}
const play = async (over?: (c: HeistChain) => Partial<HeistChain>) => {
  const f = fakeChain(over);
  return { ...f, run: await rob(f.chain, 600n, () => {}) };
};

describe("someDay", () => {
  it("is a real day of the past, from 1990 on", () => {
    expect([0, 0.5, 1 - Number.EPSILON].map(someDay)).toEqual([19900101, 20071019, 20250804]);
  });
});

describe("rob", () => {
  it("empties the contract that believes the keys, and is refused by the one that asks the witness", async () => {
    const { run, calls, aids, oracle } = await play();
    expect(run.error).toBeUndefined();
    expect(run).toMatchObject({ tenths: 600n, robbed: true, refused: "NotFinalYet" });
    expect(calls.slice(0, 2)).toEqual(["fund", "fund"]);
    expect([...calls].sort()).toEqual(
      ["fund", "fund", "lie 600", "open COPEN", "open CWITNESS", "pay 0", "refused 1"].sort(),
    );
    expect(oracle).toEqual(new Map([[run.day!, 600n]]));
    // The two contracts have the same terms, apart from whom they ask.
    const [believes, asks] = aids.map((a) => a.terms);
    expect({ ...asks!, oracle: "" }).toEqual({ ...believes!, oracle: "" });
    expect(believes).toMatchObject({
      oracle: "COPEN",
      series: "PAR_HIGH_TEMP_C",
      period: run.day,
      scale: 1,
      parts: [{ on: [{ tag: "Label", values: ["REPORTS"] }], threshold: TRIGGER, amount: LOOT }],
      people: [run.thief],
      fund: run.owner,
      token: "CXLM",
      fallback_at: 4_600n,
    });
    expect(aids.map((a) => a.outcomes[0]!.tag)).toEqual(["Paid", "Waiting"]);
    expect(run.steps.map((s) => [s.state, s.txs.map((t) => t.label).sort()])).toEqual([
      ["done", []],
      ["done", ["the first contract", "the second"]],
      ["done", ["the false number"]],
      ["done", ["the payment", "the refusal"]],
    ]);
  });

  it("lets the thief's own account sign the number, not the owner's", async () => {
    const { run } = await play();
    expect(run.steps[2]!.txs[0]!.hash).toBe(`t-lie-${run.thief!}`);
  });

  it("picks another day if somebody has made one up already", async () => {
    const taken: number[] = [];
    const { run } = await play((c) => ({
      isFree: async (day) => {
        if (taken.length < 2) {
          taken.push(day);
          return false;
        }
        return c.isFree(day);
      },
    }));
    expect(run.error).toBeUndefined();
    expect(taken).toHaveLength(2);
  });

  it("does nothing twice when an answer gets lost", async () => {
    const { run, calls } = await play((c) => ({ lie: losing(c.lie), pay: losing(c.pay) }));
    expect(run.error).toBeUndefined();
    expect(run).toMatchObject({ robbed: true, refused: "NotFinalYet" });
    expect(calls.filter((c) => /^(lie|pay)/.test(c)).sort()).toEqual(["lie 600", "pay 0"]);
    expect(run.steps.map((s) => s.txs.length)).toEqual([0, 2, 0, 1]);
  });

  it("waits until the number is final, and for a node that is behind", async () => {
    const { run } = await play((c) => ({
      pay: later(
        new ContractCallError("pay", "AidUnknown"),
        later(new ContractCallError("pay", "NotFinalYet"), c.pay),
      ),
      outcomes: later(new ContractCallError("aid", "AidUnknown"), c.outcomes),
    }));
    expect(run.error).toBeUndefined();
    expect(run).toMatchObject({ robbed: true, refused: "NotFinalYet" });
  });

  it("says what stopped it, and claims nothing that didn't happen", async () => {
    const { run } = await play(() => ({
      fund: async () => Promise.reject(new FriendbotError("GX")),
    }));
    expect(run.error).toContain("friendbot");
    expect(run.steps.map((s) => s.state)).toEqual(["failed", "todo", "todo", "todo"]);

    const { run: half } = await play(() => ({
      refused: async () => Promise.reject(new ContractCallError("pay", "SomethingElse")),
    }));
    expect(half.error).toBe("the contract answered SomethingElse");
    expect([half.refused, half.seconds]).toEqual([undefined, undefined]);
  });
});

describe("Keys", () => {
  const open: OpenOracle = { oracle: "COPEN", witness: "CWITNESS", threshold: 2 };
  const commit = "4ed1b2388259f84c4d16c7a04fe3c061b281fff5";
  const deployment = deploymentOf({
    contracts: {
      aid: { id: "CAID", deploy_tx: "d" },
      witness: {
        id: "CLIVEWITNESS",
        deploy_tx: "w",
        workflow: `bilgin-kocak/first-print/.github/workflows/witness.yml@${commit}`,
        owner: "30844607",
      },
    },
  });
  const show = (over?: (c: HeistChain) => Partial<HeistChain>) =>
    render(<Keys deployment={deployment} open={open} chainFor={() => fakeChain(over).chain} />);
  const texts = (selector: string) =>
    [...document.querySelectorAll(selector)].map((e) => e.textContent.replaceAll("\u00a0", " "));
  const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
  const slider = () => screen.getByRole<HTMLInputElement>("slider");

  it("says whose keys these are, before anything is sent", () => {
    show();
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe(
      "Don’t trust us? Take our keys.",
    );
    expect(texts("output")).toEqual(["60 °C"]);
    expect(texts(".vault .stamp")).toEqual(["100 XLM inside", "100 XLM inside"]);
    expect(texts(".heist-note")[0]).toContain(
      "The keys of this copy are public on purpose. The live oracle’s are not.",
    );
    expect(texts(".run-steps li")[2]).toContain("Sign 60 °C with 2 of the published keys");
    expect(screen.getByRole("link", { name: "What GitHub runs" }).getAttribute("href")).toBe(
      `https://github.com/bilgin-kocak/first-print/blob/${commit}/.github/workflows/witness.yml`,
    );
    expect(
      screen.getByRole("link", { name: "The witness contract" }).getAttribute("href"),
    ).toContain("CLIVEWITNESS");
  });

  it("offers only temperatures that make both contracts pay", () => {
    show();
    expect([slider().min, slider().max]).toEqual([String(TRIGGER / 10n), String(HOTTEST / 10n)]);
  });

  it("robs one contract with the visitor's number and leaves the other full", async () => {
    show();
    fireEvent.change(slider(), { target: { value: "87" } });
    press("Rob both contracts");
    expect(screen.getByRole("button", { name: "Robbing…" }).getAttribute("aria-disabled")).toBe(
      "true",
    );
    // The number is signed by now.
    fireEvent.change(slider(), { target: { value: "50" } });
    expect(texts("output")).toEqual(["87 °C"]);

    await waitFor(() => expect(texts(".demo-result")[0]).toContain("You emptied the first"));
    expect(texts(".demo-result")[0]).toContain("GitHub never signed 87 °C");
    expect(texts(".vault .stamp")).toEqual(["Empty", "Still 100 XLM"]);
    expect(texts(".vault code")).toEqual(["NotFinalYet"]);
    expect(screen.getByRole("link", { name: "the refusal" }).getAttribute("href")).toContain(
      "t-refused",
    );

    // Another number is another robbery.
    fireEvent.change(slider(), { target: { value: "70" } });
    expect(texts(".vault .stamp")).toEqual(["100 XLM inside", "100 XLM inside"]);
    expect(texts(".demo-result")).toEqual([""]);
  });

  it("says why a run stopped", async () => {
    show(() => ({ lie: async () => Promise.reject(new ContractCallError("propose", "Bad")) }));
    press("Rob both contracts");
    await waitFor(() =>
      expect(texts(".demo-result")[0]).toContain("The run stopped: the contract answered Bad."),
    );
    expect(texts(".vault .stamp")).toEqual(["100 XLM inside", "100 XLM inside"]);
    expect(screen.getByRole("button", { name: "Rob them again" })).toBeTruthy();
  });

  it("isn't there without a contract to rob or an oracle to sign for", () => {
    const { container, rerender } = render(<Keys deployment={deploymentOf()} open={open} />);
    expect(container.innerHTML).toBe("");
    rerender(<Keys open={open} />);
    expect(container.innerHTML).toBe("");
    expect(newHeist(500n).steps.map((s) => s.state)).toEqual(Array(4).fill("todo"));
  });
});
