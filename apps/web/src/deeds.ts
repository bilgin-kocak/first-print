/**
 * What a visitor can do in a market, betting, settling and collecting, and what the page says about
 * it afterwards.
 */
import { useEffect, useState } from "react";
import type { Position, Side } from "@first-print/bindings/market";
import { ContractCallError, TransactionFailedError } from "@first-print/chain/tx";
import { Keypair } from "@stellar/stellar-sdk";
import { xlm } from "./format";
import type { MarketChain } from "./market-chain";
import { BET, about, holding } from "./next";
import type { Look, Seen } from "./pools";
import { keepAccount, onAccountLink, openAccount, type TestAccount } from "./test-account";
import { trouble, unclear } from "./trouble";

/** What became of a visitor's action. */
export interface Said {
  text: string;
  bad?: boolean;
  tx?: string;
  /** The call that went through. Its button goes away now, not once the contract is read again. */
  did?: "settle" | "collect";
  /** Whether that is all there is to say about what the account has in the market. */
  enough?: (now: Seen) => boolean;
  /**
   * What to say instead once the contract shows more: that a call whose answer got lost went
   * through, or that the market has settled.
   */
  late?: (now: Seen) => Said | undefined;
}

interface Deed {
  /** While it is under way. */
  doing: string;
  /** What has happened if it went through. */
  landed: string;
  send: (chain: MarketChain, kp: Keypair) => Promise<Said>;
  /** What the contract shows about it later, compared with what the account had before. */
  late: (now: Seen, was?: Position) => Said | undefined;
}

function bet(id: number, side: Side["tag"]): Deed {
  const only = { yes: side === "Yes" ? BET : 0n, no: side === "No" ? BET : 0n };
  const staked = (p: Position | undefined) => (side === "Yes" ? p?.yes : p?.no);
  const done: Said = {
    text: `You bet ${xlm(BET)} XLM on ${side.toUpperCase()}.`,
    enough: ({ market, position: p }) =>
      market?.state.tag === "Open" && p?.yes === only.yes && p.no === only.no,
  };
  return {
    doing: "Placing the bet…",
    landed: "the bet landed",
    send: async (chain, kp) => ({
      ...done,
      tx: await chain.bet(kp, BigInt(id), { tag: side, values: undefined }, BET),
    }),
    late: (now, was) => {
      const [before, after] = [staked(was), staked(now.position)];
      return before !== undefined && after !== undefined && after > before ? done : undefined;
    },
  };
}

const settle = (id: number): Deed => ({
  doing: "Asking the contract to settle…",
  landed: "the market settled",
  send: async (chain, kp) => ({
    text: "You settled this market.",
    tx: await chain.settle(kp, BigInt(id)),
    did: "settle",
  }),
  late: ({ market }) =>
    market && market.state.tag !== "Open" ? { text: "This market has settled." } : undefined,
});

function collect(id: number): Deed {
  const enough = ({ position }: Seen) => position?.claimed === true;
  return {
    doing: "Collecting…",
    landed: "you were paid",
    send: async (chain, kp) => {
      const { amount, tx } = await chain.claim(kp, BigInt(id));
      return { text: `You collected ${about(amount)} XLM.`, tx, did: "collect", enough };
    },
    late: (now) => (enough(now) ? { text: holding(now.position, now.market), enough } : undefined),
  };
}

/** The contract's refusals that a visitor can run into, in words. */
const REFUSED: Record<string, string> = {
  BettingClosed: "Betting on this market is closed.",
  NotReady:
    "Not yet. The oracle has no final figure for this version, and the deadline hasn’t passed.",
  AlreadySettled: "Someone else has settled this market.",
  NothingToClaim: "This account has nothing to collect here.",
  AlreadyClaimed: "This account has already collected.",
  BalanceError: "This account doesn’t have enough test XLM left for that.",
};

function failed(e: unknown, landed: string, late: Said["late"]): Said {
  if (unclear(e))
    return {
      text: `That may not have gone through: ${trouble(e)}. If ${landed}, it shows here within a minute.`,
      bad: true,
      late,
    };
  const why = e instanceof ContractCallError ? REFUSED[e.contractError] : undefined;
  return {
    text: why ?? `That didn’t go through: ${trouble(e)}. You can try again.`,
    bad: true,
    tx: e instanceof TransactionFailedError ? e.hash : undefined,
    late,
  };
}

/**
 * Runs what the visitor does, one thing at a time: `work` is the one under way, `said` what became
 * of the last one in each market.
 */
export function useDeeds(
  chain: MarketChain | undefined,
  { account, shown, show }: TestAccount,
  look: Look,
) {
  const [work, setWork] = useState<{ id: number; text: string }>();
  const [said, setSaid] = useState<Readonly<Record<number, Said>>>({});
  // It was said to the account that was on the page until then.
  useEffect(() => onAccountLink(() => setSaid({})), []);

  /** Uses the visitor's account, made and funded first if it has to be. */
  async function run(id: number, deed: Deed) {
    if (!chain) return;
    // Another tab may have made an account since this one was opened.
    const known = account ?? openAccount();
    const kp = known ?? Keypair.random();
    const pk = kp.publicKey();
    let was: Position | undefined;
    let result: Said;
    setWork({ id, text: known ? deed.doing : "Making your test account…" });
    try {
      if (!known) keepAccount(kp);
      [was] = await Promise.all([
        chain.position(BigInt(id), pk).catch(() => undefined),
        chain.fund(pk),
      ]);
      show(kp);
      setWork({ id, text: deed.doing });
      result = await deed.send(chain, kp);
    } catch (e) {
      result = failed(e, deed.landed, (now) => deed.late(now, was));
    }
    // If the visitor has opened another account's link in the meantime, this isn't about the
    // account on the page.
    if (!shown.current || shown.current === pk) setSaid((old) => ({ ...old, [id]: result }));
    setWork(undefined);
    await look([id], shown.current ?? pk);
  }

  return {
    work,
    said,
    bet: (id: number, side: Side["tag"]) => void run(id, bet(id, side)),
    settle: (id: number) => void run(id, settle(id)),
    collect: (id: number) => void run(id, collect(id)),
  };
}

export type Deeds = ReturnType<typeof useDeeds>;
