/**
 * What every run on testnet has in common, whatever it plays: the steps that its card shows, and
 * calls that get through a slow or silent network without being made twice.
 */
import { ContractCallError, TransactionFailedError } from "@first-print/chain/tx";
import { trouble, unclear } from "./trouble";

export interface Step<Id extends string = string> {
  id: Id;
  state: "todo" | "doing" | "done" | "failed";
  /** `lost`: a transaction that somebody else's got ahead of, so it was tried again. */
  txs: Array<{ label: string; hash: string; lost?: boolean }>;
}

export interface Steps<Id extends string = string> {
  steps: Step<Id>[];
  /** What stopped the run, in words. */
  error?: string;
}

interface Sleeper {
  sleep(ms: number): Promise<void>;
}

/** A node can be a ledger or two behind the one that took our last transaction. */
export const BEHIND_TRIES = 6;
/** How often to make a call when the network doesn't say what became of it. */
export const LOST_TRIES = 4;
/** By then a call that did get through shows on the ledger. */
export const LOST_WAIT_MS = 6_000;
/** How often to try for a number that others can get first. */
const NUMBER_TRIES = 5;

export const newSteps = <Id extends string>(ids: readonly Id[]): Step<Id>[] =>
  ids.map((id) => ({ id, state: "todo", txs: [] }));

/** True once a run has nothing more to do. */
export const finished = (r: Steps) =>
  r.error !== undefined || r.steps.every((s) => s.state === "done");

/** Holds a run's state and reports it after every change. */
export function track<Id extends string, R extends Steps<Id>>(first: R, report: (r: R) => void) {
  let run = first;
  const set = (change: Partial<R>) => {
    run = { ...run, ...change };
    report(run);
  };
  const setStep = (id: Id, change: Partial<Step<Id>>) =>
    set({ steps: run.steps.map((s) => (s.id === id ? { ...s, ...change } : s)) } as Partial<R>);
  return {
    now: () => run,
    set,
    setStep,
    landed: (id: Id, label: string, hash: string, lost?: boolean) =>
      setStep(id, { txs: [...run.steps.find((s) => s.id === id)!.txs, { label, hash, lost }] }),
    /** The same for the first of two that go on side by side, whichever is there first. */
    landedFirst: (id: Id, label: string, hash: string) =>
      setStep(id, { txs: [{ label, hash }, ...run.steps.find((s) => s.id === id)!.txs] }),
    step: async <T>(id: Id, work: () => Promise<T>): Promise<T> => {
      setStep(id, { state: "doing" });
      const v = await work();
      setStep(id, { state: "done" });
      return v;
    },
    /** Ends the run: what was being done has failed. */
    stop: (e: unknown) =>
      set({
        error: trouble(e),
        steps: run.steps.map((s) => (s.state === "doing" ? { ...s, state: "failed" } : s)),
      } as Partial<R>),
  };
}

/**
 * Waits for two halves that go on at the same time, also when one of them fails. What the other one
 * still reported after the end would show up in the next run.
 */
export async function bothOf<A, B>(a: Promise<A>, b: Promise<B>): Promise<[A, B]> {
  await Promise.allSettled([a, b]);
  return Promise.all([a, b]);
}

/**
 * Makes a call that needs what our last transaction changed. A node that is behind still refuses it
 * with `early`, before anything is sent.
 */
export async function after<T>(chain: Sleeper, early: string, call: () => Promise<T>): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await call();
    } catch (e) {
      if (!(e instanceof ContractCallError) || e.contractError !== early || i === BEHIND_TRIES)
        throw e;
      await chain.sleep(2_000);
    }
  }
}

/**
 * Makes a call that changes nothing, once more whenever the network gives no clear answer. Of two
 * nodes that are asked at the same time, one can be behind.
 */
export async function untilClear<T>(chain: Sleeper, call: () => Promise<T>): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await call();
    } catch (e) {
      if (!unclear(e) || i === LOST_TRIES) throw e;
      await chain.sleep(2_000);
    }
  }
}

/**
 * Makes a call again if its answer got lost, but only while the contract shows that it isn't done.
 * Returns nothing if it is, also when somebody else has done it: then the contract refuses the call
 * with `already`. An account's transactions are numbered, so of two that are on their way at the
 * same time, only one can land.
 */
export async function unlessDone<T>(
  chain: Sleeper,
  done: () => Promise<boolean>,
  call: () => Promise<T>,
  already?: string,
): Promise<T | undefined> {
  for (let i = 1; ; i++) {
    try {
      if (i > 1 && (await done())) return undefined;
      return await call();
    } catch (e) {
      if (already && e instanceof ContractCallError && e.contractError === already)
        return undefined;
      if (!unclear(e)) {
        // Somebody else's transaction may have got ahead of ours in the same ledger.
        if (await done().catch(() => false)) return undefined;
        throw e;
      }
      if (i === LOST_TRIES) throw e;
      await chain.sleep(LOST_WAIT_MS);
    }
  }
}

/**
 * Opens something that its contract numbers. Two visitors at the same moment get the same number
 * simulated and only one keeps it, so the other tries again and `beaten` hears of it. If just the
 * answer got lost, there may be one already. Nobody uses it.
 */
export async function numbered<T>(
  chain: Sleeper,
  beaten: (hash: string, attempt: number) => void,
  open: () => Promise<T>,
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await open();
    } catch (e) {
      const taken = e instanceof TransactionFailedError && e.status === "FAILED";
      if (!(taken || unclear(e)) || attempt === NUMBER_TRIES) throw e;
      if (taken) beaten(e.hash, attempt);
      await chain.sleep(1_000 + Math.random() * 6_000);
    }
  }
}
