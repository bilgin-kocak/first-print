/**
 * Robs a contract on testnet from the visitor's browser. Two contracts hold 100 XLM each for the
 * case that Paris gets very hot on some day. The visitor makes a temperature up and signs it with
 * the oracle's own keys, which are published. The contract that asks this oracle pays the thief.
 * The one that asks the witness doesn't, because GitHub's signature is missing.
 */
import { Keypair } from "@stellar/stellar-sdk";
import { PARIS } from "./data";
import { LABEL, type HeistChain, type Vault } from "./heist-chain";
import {
  after,
  bothOf,
  newSteps,
  numbered,
  track,
  unlessDone,
  untilClear,
  type Steps,
} from "./run";

/** What lies in each contract, in stroops. */
export const LOOT = 100n * 10_000_000n;
/** Both contracts pay from this temperature on, in tenths of a degree. Paris never had it. */
export const TRIGGER = 500n;
/** The most that the visitor can make up. */
export const HOTTEST = 990n;

/** By then the money of the contract that wasn't robbed can go back to its owner. */
const FALLBACK_SECONDS = 3_600;

export type HeistStep = "accounts" | "open" | "lie" | "rob";
const STEPS: readonly HeistStep[] = ["accounts", "open", "lie", "rob"];

export interface HeistRun extends Steps<HeistStep> {
  /** The temperature that the visitor made up, in tenths of a degree. */
  tenths: bigint;
  /** The day it is for, 20110303. */
  day?: number;
  /** Public keys only: the owners of the first and of the second contract's money. */
  owners?: readonly [string, string];
  thief?: string;
  /** Whether the first contract has paid the thief. */
  robbed?: boolean;
  /** Why the second one didn't: its error. */
  refused?: string;
  /** From the visitor's click until both had answered. */
  seconds?: number;
}

export const newHeist = (tenths: bigint): HeistRun => ({ tenths, steps: newSteps(STEPS) });

const FROM = Date.UTC(1990, 0, 1);
const DAYS = 13_000;

/** A day of the past, 20110303. `chance` is from 0 up to 1. */
export function someDay(chance: number): number {
  const date = new Date(FROM + Math.floor(chance * DAYS) * 86_400_000);
  return Number(date.toISOString().slice(0, 10).replaceAll("-", ""));
}

/** One that the oracle has no number for: other visitors have made up some. */
async function freeDay(chain: HeistChain): Promise<number> {
  for (;;) {
    const day = someDay(Math.random());
    if (await chain.isFree(day)) return day;
  }
}

/** Plays the robbery to the end. Never throws: a failure ends the run with `error`. */
export async function rob(
  chain: HeistChain,
  tenths: bigint,
  report: (r: HeistRun) => void,
): Promise<HeistRun> {
  const t = track<HeistStep, HeistRun>(newHeist(tenths), report);
  const began = Date.now();
  const [first, second, thief] = [Keypair.random(), Keypair.random(), Keypair.random()];

  /** Puts an owner's money into one of the contracts. */
  async function fill(vault: Vault, owner: Keypair, day: number): Promise<bigint> {
    const beaten = (tx: string, n: number) => t.landed("open", `try ${n} failed`, tx, true);
    const { id, tx } = await numbered(chain, beaten, async () =>
      vault.open(owner, {
        oracle: vault.asks,
        series: PARIS.id,
        period: day,
        cmp: { tag: "Gte", values: undefined },
        scale: PARIS.scale,
        parts: [{ on: [{ tag: "Label", values: [LABEL] }], threshold: TRIGGER, amount: LOOT }],
        people: [thief.publicKey()],
        fund: owner.publicKey(),
        token: chain.token,
        fallback_at: BigInt((await chain.ledgerTime()) + FALLBACK_SECONDS),
      }),
    );
    if (vault === chain.trusting) t.landedFirst("open", "the first contract", tx);
    else t.landed("open", "the second", tx);
    return id;
  }

  async function empty({ outcomes, pay }: Vault, id: bigint): Promise<void> {
    const paid = await unlessDone(
      chain,
      async () => (await outcomes(id))[0]!.tag === "Paid",
      // A figure is final a second after it was signed.
      () => after(chain, "NotFinalYet", () => after(chain, "AidUnknown", () => pay(thief, id))),
      "NothingLeft",
    );
    if (paid) t.landedFirst("rob", "the payment", paid.tx);
    t.set({ robbed: true });
  }

  async function ask(id: bigint, day: number): Promise<void> {
    // Only a node that has the contract's money on record can say why it doesn't pay.
    await after(chain, "AidUnknown", () => chain.careful.outcomes(id));
    const { code, tx } = await untilClear(chain, () => chain.refused(second, id, day));
    t.landed("rob", "the refusal", tx);
    t.set({ refused: code });
  }

  try {
    const day = await t.step("accounts", async () => {
      const [free] = await Promise.all([
        freeDay(chain),
        ...[first, second, thief].map((kp) => chain.fund(kp.publicKey())),
      ]);
      t.set({
        day: free,
        owners: [first.publicKey(), second.publicKey()],
        thief: thief.publicKey(),
      });
      return free;
    });

    // Each owner has an account of their own, so neither waits for the other's transaction.
    const [money, kept] = await t.step("open", () =>
      bothOf(fill(chain.trusting, first, day), fill(chain.careful, second, day)),
    );
    // Only now: a contract takes more work to open once there is a number for its day. An owner's
    // transaction that was worked out before that would run out of its budget and fail.
    await t.step("lie", async () => {
      const lie = await unlessDone(
        chain,
        async () => !(await chain.isFree(day)),
        () => chain.lie(thief, day, tenths),
      );
      if (lie) t.landed("lie", "the false number", lie);
    });

    await t.step("rob", async () => {
      await bothOf(empty(chain.trusting, money), ask(kept, day));
      t.set({ seconds: Math.round((Date.now() - began) / 1000) });
    });
  } catch (e) {
    t.stop(e);
  }
  return t.now();
}
