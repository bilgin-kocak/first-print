/** Robbing a contract with the published keys: the run on testnet, and the part of the page. */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Outcome, Terms } from "@first-print/bindings/aid";
import { ContractCallError, FriendbotError } from "@first-print/chain/tx";
import { Keys } from "../src/components/Keys";
import type { OpenOracle } from "../src/data";
import { HOTTEST, LOOT, TRIGGER, newHeist, rob, someDay, type HeistRun } from "../src/heist";
import type { HeistChain, Vault } from "../src/heist-chain";
import { LOST_TRIES } from "../src/run";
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

/** One of the contracts with money, which asks `asks` and gets the answer `says`. */
function fakeVault(
  id: string,
  asks: string,
  calls: string[],
  says: (day: number) => bigint | undefined,
) {
  const aids: Array<{ terms: Terms; outcomes: Outcome[] }> = [];
  const vault: Vault = {
    id,
    asks,
    open: async (kp, terms) => {
      expect(kp.publicKey()).toBe(terms.fund);
      calls.push(`${id} opens`);
      aids.push({ terms, outcomes: unlocked("Waiting") });
      return { id: BigInt(aids.length - 1), tx: `t-open-${id}` };
    },
    pay: async (kp, n) => {
      const aid = aids[Number(n)]!;
      if (aid.outcomes[0]!.tag !== "Waiting") throw new ContractCallError("pay", "NothingLeft");
      const said = says(aid.terms.period);
      if (said === undefined) throw new ContractCallError("pay", "NotFinalYet");
      expect(aid.terms.people).toEqual([kp.publicKey()]);
      calls.push(`${id} pays`);
      aid.outcomes = unlocked(said >= aid.terms.parts[0]!.threshold ? "Paid" : "Returned");
      return { outcomes: aid.outcomes, tx: "t-pay" };
    },
    outcomes: async (n) => aids[Number(n)]!.outcomes,
  };
  return { vault, aids };
}

/**
 * The oracle, the witness and the two contracts that ask them, in memory. The witness has nothing
 * from GitHub for a number that somebody made up.
 */
function fakeChain(over: (c: HeistChain) => Partial<HeistChain> = () => ({})) {
  const calls: string[] = [];
  const oracle = new Map<number, bigint>();
  const trusting = fakeVault("CTRUSTING", "COPEN", calls, (day) => oracle.get(day));
  const careful = fakeVault("CCAREFUL", "CWITNESS", calls, () => undefined);
  const chain: HeistChain = {
    trusting: trusting.vault,
    careful: careful.vault,
    token: "CXLM",
    ledgerTime: async () => 1_000,
    fund: async () => void calls.push("fund"),
    isFree: async (day) => !oracle.has(day),
    lie: async (kp, day, tenths) => {
      calls.push(`lie ${tenths}`);
      oracle.set(day, tenths);
      return `t-lie-${kp.publicKey()}`;
    },
    refused: async (kp, id, day) => {
      expect(careful.aids[Number(id)]!.terms).toMatchObject({ fund: kp.publicKey(), period: day });
      calls.push("CCAREFUL refuses");
      return { code: "NotFinalYet", tx: "t-refused" };
    },
    sleep: async () => {},
  };
  Object.assign(chain, over({ ...chain }));
  return { chain, calls, aids: [trusting.aids, careful.aids].map((a) => () => a[0]!), oracle };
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
    expect(calls.slice(0, 3)).toEqual(["fund", "fund", "fund"]);
    expect(calls.slice(3, 5).sort()).toEqual(["CCAREFUL opens", "CTRUSTING opens"]);
    expect(calls[5]).toBe("lie 600");
    expect(calls.slice(6).sort()).toEqual(["CCAREFUL refuses", "CTRUSTING pays"]);
    expect(oracle).toEqual(new Map([[run.day!, 600n]]));
    // The two contracts have the same terms, apart from whom they ask and whose money it is.
    const [believes, asks] = aids.map((a) => a().terms);
    expect(asks).toEqual({ ...believes!, oracle: "CWITNESS", fund: run.owners![1] });
    expect(believes).toMatchObject({
      oracle: "COPEN",
      series: "PAR_HIGH_TEMP_C",
      period: run.day,
      scale: 1,
      parts: [{ on: [{ tag: "Label", values: ["REPORTS"] }], threshold: TRIGGER, amount: LOOT }],
      people: [run.thief],
      fund: run.owners![0],
      token: "CXLM",
      fallback_at: 4_600n,
    });
    expect(aids.map((a) => a().outcomes[0]!.tag)).toEqual(["Paid", "Waiting"]);
    // The first contract stands before the second, whichever was there first.
    expect(run.steps.map((s) => [s.state, s.txs.map((t) => t.label)])).toEqual([
      ["done", []],
      ["done", ["the first contract", "the second"]],
      ["done", ["the false number"]],
      ["done", ["the payment", "the refusal"]],
    ]);
  });

  it("gives everybody an account of their own, so that nobody waits for another", async () => {
    const { run } = await play();
    expect(run.steps[2]!.txs[0]!.hash).toBe(`t-lie-${run.thief!}`);
    expect(new Set([...run.owners!, run.thief]).size).toBe(3);
  });

  it.each([
    ["trusting", "CTRUSTING opens"],
    ["careful", "CCAREFUL opens"],
  ] as const)(
    "waits for both contracts' money before it signs, also if the %s one is slow",
    async (one, opens) => {
      const { run, calls } = await play((c) => ({
        [one]: {
          ...c[one],
          open: async (...with_: Parameters<Vault["open"]>) => {
            await new Promise((r) => setTimeout(r, 20));
            return c[one].open(...with_);
          },
        },
      }));
      expect(run.error).toBeUndefined();
      expect(calls.indexOf(opens)).toBe(4);
      expect(calls[5]).toBe("lie 600");
      // Whichever landed first, the first contract is named first.
      expect(run.steps[1]!.txs.map((t) => t.label)).toEqual(["the first contract", "the second"]);
    },
  );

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
    const { run, calls } = await play((c) => ({
      lie: losing(c.lie),
      trusting: { ...c.trusting, pay: losing(c.trusting.pay) },
    }));
    expect(run.error).toBeUndefined();
    expect(run).toMatchObject({ robbed: true, refused: "NotFinalYet" });
    expect(calls.filter((c) => /lie|pays/.test(c))).toEqual(["lie 600", "CTRUSTING pays"]);
    expect(run.steps.map((s) => s.txs.length)).toEqual([0, 2, 0, 1]);
  });

  it("waits until the number is final, and for a node that is behind", async () => {
    const { run } = await play(({ trusting, careful }) => ({
      trusting: {
        ...trusting,
        pay: later(
          new ContractCallError("pay", "AidUnknown"),
          later(new ContractCallError("pay", "NotFinalYet"), trusting.pay),
        ),
      },
      careful: {
        ...careful,
        outcomes: later(new ContractCallError("aid", "AidUnknown"), careful.outcomes),
      },
    }));
    expect(run.error).toBeUndefined();
    expect(run).toMatchObject({ robbed: true, refused: "NotFinalYet" });
  });

  it("asks for the refusal again if the network gave no clear answer", async () => {
    const behind = new Error("pay: transaction t failed with #3, the simulation with #2");
    const { run, calls } = await play((c) => ({
      refused: later(behind, later(behind, c.refused)),
    }));
    expect(run.error).toBeUndefined();
    expect(run.refused).toBe("NotFinalYet");
    expect(calls.filter((c) => /refuses/.test(c))).toHaveLength(1);

    const never = vi.fn(() => Promise.reject(behind));
    const { run: stopped } = await play(() => ({ refused: never }));
    expect(stopped.error).toBe("the network gave no clear answer");
    expect(never).toHaveBeenCalledTimes(LOST_TRIES);
  });

  it.each<[string, (c: HeistChain, wait: Promise<void>) => Partial<HeistChain>]>([
    [
      "the money",
      (c, wait) => ({
        trusting: {
          ...c.trusting,
          open: async () => Promise.reject(new ContractCallError("open", "Bad")),
        },
        careful: { ...c.careful, open: (kp, terms) => wait.then(() => c.careful.open(kp, terms)) },
      }),
    ],
    [
      "the robbery",
      (c, wait) => ({
        trusting: { ...c.trusting, pay: (kp, id) => wait.then(() => c.trusting.pay(kp, id)) },
        refused: async () => Promise.reject(new ContractCallError("pay", "Bad")),
      }),
    ],
  ])(
    "doesn't end while one half of %s is on its way, or that would show in the next run",
    async (_, over) => {
      const soon = () => new Promise((done) => setTimeout(done, 20));
      let arrive = () => {};
      const wait = new Promise<void>((done) => (arrive = done));
      const reports: HeistRun[] = [];
      const run = rob(fakeChain((c) => over(c, wait)).chain, 600n, (r) => reports.push(r));
      await soon();
      expect(reports.at(-1)!.error).toBeUndefined();
      arrive();
      const ended = await run;
      expect(ended.error).toBe("the contract answered Bad");
      await soon();
      expect(reports.at(-1)).toBe(ended);
    },
  );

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
  const open: OpenOracle = {
    oracle: "COPEN",
    witness: "CWITNESS",
    threshold: 2,
    aid: "CTRUSTING",
    witnessCode: "4a42",
  };
  const commit = "4ed1b2388259f84c4d16c7a04fe3c061b281fff5";
  const deployment = deploymentOf({
    wasm: { witness: { sha256: "4a42", upload_tx: "u" } },
    contracts: {
      aid: { id: "CCAREFUL", deploy_tx: "d" },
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
    expect(screen.getByRole("slider", { name: "Say that Paris reached" })).toBeTruthy();
    expect(texts(".vault .stamp")).toEqual(["100 XLM inside", "100 XLM inside"]);
    expect(texts(".run-status")[0]).toContain(
      "These three keys are public on purpose. The live oracle’s are not.",
    );
    expect(texts(".run-steps li")[2]).toContain("Sign 60 °C with 2 of the published keys");
    expect(screen.getByRole("link", { name: "What GitHub runs" }).getAttribute("href")).toBe(
      `https://github.com/bilgin-kocak/first-print/blob/${commit}/.github/workflows/witness.yml`,
    );
    expect(
      screen.getByRole("link", { name: "The live oracle’s witness" }).getAttribute("href"),
    ).toContain("CLIVEWITNESS");
    expect(texts(".proof-end")[0]).toContain("The live oracle has a witness with the same code");
    expect(texts(".proof-end")[0]).toContain(
      "Our keys can still hold its number back, or cancel it.",
    );
  });

  it("keeps the proof and the way in for other accounts closed, under the names that links use", () => {
    const { container, rerender } = show();
    const folds = () =>
      [...container.querySelectorAll("details.fold")].map((d) => [
        d.id,
        (d as HTMLDetailsElement).open,
        d.querySelector("h3")!.textContent.replaceAll("\u00a0", " "),
      ]);
    const account = ["your-account", false, "Don’t trust our account? Use yours."];
    // Before the witness has seen a run there is nothing that GitHub signed.
    expect(folds()).toEqual([account]);
    const confirmations = [
      { repository: "bilgin-kocak/first-print", run: "1", figures: 56, at: "2026-12-31", tx: "t" },
    ];
    rerender(<Keys deployment={{ ...deployment, confirmations }} open={open} />);
    expect(folds()).toEqual([
      ["signed", false, "What GitHub signed for 22 °C and 18.9 °C"],
      account,
    ]);
    expect(container.querySelectorAll("#signed .proof li")).toHaveLength(4);
    const { aid } = deployment.contracts;
    rerender(<Keys deployment={deploymentOf({ contracts: { aid } })} open={open} />);
    expect(folds()).toEqual([]);
  });

  it("names both contracts, and the oracle and the witness that they ask", () => {
    show();
    const hrefs = [...document.querySelectorAll(".vault a")].map((a) =>
      a.getAttribute("href")!.split("/").at(-1),
    );
    expect(hrefs).toEqual(["CTRUSTING", "COPEN", "CCAREFUL", "CWITNESS"]);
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

    await waitFor(() => expect(texts(".run-status")[0]).toContain("You emptied the first"));
    expect(texts(".run-status")[0]).toContain("GitHub never signed 87 °C");
    expect(texts(".vault .stamp")).toEqual(["Empty", "Still 100 XLM"]);
    expect(texts(".vault-is")[1]).toContain("GitHub never signed 87 °C");
    expect(texts(".run-note")).toEqual([
      "Both asked for the same number. The oracle said 87 °C. The witness has nothing that GitHub signed, so the second contract refused with NotFinalYet: it has no confirmed figure to pay on.",
    ]);
    expect(screen.getByRole("link", { name: "the refusal" }).getAttribute("href")).toContain(
      "t-refused",
    );

    // Another number is another robbery.
    fireEvent.change(slider(), { target: { value: "70" } });
    expect(texts(".vault .stamp")).toEqual(["100 XLM inside", "100 XLM inside"]);
    expect(texts(".run-status")[0]).toContain("On testnet, with test money");
  });

  it("says why a run stopped", async () => {
    show(() => ({ lie: async () => Promise.reject(new ContractCallError("propose", "Bad")) }));
    press("Rob both contracts");
    await waitFor(() =>
      expect(texts(".run-status")[0]).toContain("The run stopped: the contract answered Bad."),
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
