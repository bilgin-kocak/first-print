/**
 * What a visitor can do with the offer of cover that is still open: buy from it, settle it once the
 * figures are in, and collect. The account is the one of the open markets, because this payout
 * comes weeks later too (PLAN C43).
 */
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { Cover, Offer } from "@first-print/bindings/cover";
import { ContractCallError } from "@first-print/chain/tx";
import { Keypair } from "@stellar/stellar-sdk";
import { COVER } from "./buy-cover";
import type { CoverChain } from "./cover-chain";
import { xlm } from "./format";
import { EVERY_MS, onScreen } from "./pools";
import { unlessDone } from "./run";
import { keepAccount, onAccountLink, openAccount, type TestAccount } from "./test-account";
import { trouble, unclear } from "./trouble";

/** What the contract last said about the offer, and about what `of` has bought from it. */
export interface SeenOffer {
  offer?: Offer;
  mine?: Cover;
  of?: string;
  /** The last read got no answer. */
  failed?: boolean;
}

/** What became of the visitor's last action. */
export interface Told {
  text: string;
  bad?: boolean;
  tx?: string;
}

/** What the contract owes for a cover that it hasn't paid yet, in stroops. */
export function owedOn({ offer, mine }: SeenOffer): bigint {
  if (!offer || !mine || mine.paid) return 0n;
  if (offer.outcome.tag === "Changed") return mine.amount;
  return offer.outcome.tag === "Refund" ? mine.premium : 0n;
}

/** The contract's refusals that a visitor can run into, in words. */
const REFUSED: Record<string, string> = {
  SalesClosed: "Nobody can buy this cover any more.",
  SoldOut: "All of this cover is sold.",
  NotFinalYet: "Not yet. The oracle doesn’t have the final figures it takes.",
  BalanceError: "This account doesn’t have enough test XLM left for that.",
};

function failed(e: unknown): Told {
  const why = e instanceof ContractCallError ? REFUSED[e.contractError] : undefined;
  return {
    text:
      why ??
      (unclear(e)
        ? `That may not have gone through: ${trouble(e)}. If it did, it shows here within a minute.`
        : `That didn’t go through: ${trouble(e)}. You can try again.`),
    bad: true,
  };
}

/** Reads the offer now, and every 12 seconds while `box` is on screen. */
export function useStanding(
  chain: CoverChain | undefined,
  id: number | undefined,
  { account, user, shown, show }: TestAccount,
  box: RefObject<Element | null>,
) {
  const [seen, setSeen] = useState<SeenOffer>({});
  const [work, setWork] = useState<string>();
  const [told, setTold] = useState<Told>();
  /** Reads can come back out of order. An older one never replaces a newer one. */
  const reads = useRef({ asked: 0, newest: 0, running: 0 });

  const look = useCallback(
    async (of: string | undefined) => {
      if (!chain || id === undefined) return;
      const n = ++reads.current.asked;
      reads.current.running++;
      const put = (next: (old: SeenOffer) => SeenOffer) => {
        if (n < reads.current.newest) return;
        reads.current.newest = n;
        setSeen(next);
      };
      try {
        const [offer, mine] = await Promise.all([
          chain.offer(BigInt(id)),
          of ? chain.cover(BigInt(id), of) : undefined,
        ]);
        put(() => ({ offer, mine, of }));
      } catch (e) {
        console.warn(e);
        put((old) => ({ ...old, failed: true }));
      }
      reads.current.running--;
    },
    [chain, id],
  );

  useEffect(() => {
    void look(user);
    const t = setInterval(() => {
      if (onScreen(box.current) && reads.current.running === 0) void look(user);
    }, EVERY_MS);
    return () => clearInterval(t);
  }, [look, user, box]);
  // It was said to the account that was on the page until then.
  useEffect(() => onAccountLink(() => setTold(undefined)), []);

  /** Uses the visitor's account, made and funded first if it has to be. */
  async function run(doing: string, send: (c: CoverChain, kp: Keypair) => Promise<Told>) {
    if (!chain) return;
    // Another tab may have made an account since this one was opened.
    const known = account ?? openAccount();
    const kp = known ?? Keypair.random();
    const pk = kp.publicKey();
    let result: Told;
    setWork(known ? doing : "Making your test account…");
    try {
      if (!known) keepAccount(kp);
      await chain.fund(pk);
      show(kp);
      setWork(doing);
      result = await send(chain, kp);
    } catch (e) {
      result = failed(e);
    }
    // The visitor may have opened another account's link in the meantime.
    if (!shown.current || shown.current === pk) setTold(result);
    await look(shown.current ?? pk);
    setWork(undefined);
  }

  const at = BigInt(id ?? 0);
  return {
    // What the account before this one had here says nothing about this one.
    seen: seen.of === user ? seen : { ...seen, mine: undefined },
    work,
    told,
    buy: () =>
      void run("Buying the cover…", async (c, kp) => {
        const had = async () => (await c.cover(at, kp.publicKey())).amount;
        const before = await had();
        const sent = await unlessDone(
          c,
          async () => (await had()) > before,
          () => c.buy(kp, at, COVER),
        );
        return { text: `You bought ${xlm(COVER)} XLM of cover.`, tx: sent?.tx };
      }),
    settle: () =>
      void run("Asking the contract to compare the figures…", async (c, kp) => {
        const settled = async () => (await c.offer(at)).outcome.tag !== "Open";
        const tx = await unlessDone(c, settled, () => c.settle(kp, at), "AlreadySettled");
        return { text: "The contract has compared the figures.", tx };
      }),
    collect: () =>
      void run("Collecting…", async (c, kp) => {
        const paid = async () => (await c.cover(at, kp.publicKey())).paid;
        const call = () => c.payBuyer(kp, at, kp.publicKey());
        const sent = await unlessDone(c, paid, call, "NothingToPay");
        return { text: "You have been paid.", tx: sent?.tx };
      }),
  };
}
