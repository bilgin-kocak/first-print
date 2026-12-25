import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { Market, Position, Side } from "@first-print/bindings/market";
import { payout } from "@first-print/chain/payout";
import { ContractCallError, TransactionFailedError } from "@first-print/chain/tx";
import { Keypair } from "@stellar/stellar-sdk";
import { explorer } from "../config";
import { PAYEMS, type Deployment } from "../data";
import { monthDay, until, utc, xlm } from "../format";
import {
  BET,
  accountLink,
  chance,
  keepAccount,
  keptAccount,
  linksAccount,
  nextPairs,
  openAccount,
  owed,
  pays,
  startWith,
  type Contest,
  type Pair,
} from "../next";
import { marketChain, type MarketChain } from "../open-market";
import { verdictOf } from "../question";
import { trouble, unclear } from "../trouble";
import { Button, Copy, Ext, Hash, Stamp, useHandover } from "./ui";

/** How often the pools are read again while the section is on screen, so that a bet from elsewhere shows up. */
const EVERY_MS = 12_000;

type SideTag = Side["tag"];
/** What the contract last said about one market. */
interface Seen {
  market?: Market;
  position?: Position;
  /** The account that the position belongs to. */
  of?: string;
  /** The last read got no answer. */
  failed?: boolean;
}
type Deed = "bet" | "settle" | "claim";
/** What became of a visitor's action. */
interface Said {
  text: string;
  bad?: boolean;
  tx?: string;
  /** Whether that is all there is to say about what the account has in the market. */
  enough?: (now: Seen) => boolean;
  /** What to say instead once the contract shows more: that a call whose answer got lost went through, or that the market has settled. */
  late?: (now: Seen) => Said | undefined;
}

const DOING: Record<Deed, string> = {
  bet: "Placing the bet…",
  settle: "Asking the contract to settle…",
  claim: "Collecting…",
};
const LANDED: Record<Deed, string> = { bet: "the bet landed", settle: "the market settled", claim: "you were paid" };
/** The contract's refusals that a visitor can run into, in words. */
const REFUSED: Record<string, string> = {
  BettingClosed: "Betting on this market is closed.",
  NotReady: "Not yet. The oracle has no final figure for this version, and the deadline hasn’t passed.",
  AlreadySettled: "Someone else has settled this market.",
  NothingToClaim: "This account has nothing to collect here.",
  AlreadyClaimed: "This account has already collected.",
};

function failed(e: unknown, what: Deed, late: Said["late"]): Said {
  if (unclear(e)) return { text: `That may not have gone through: ${trouble(e)}. If ${LANDED[what]}, it shows here within a minute.`, bad: true, late };
  const why = e instanceof ContractCallError ? REFUSED[e.contractError] : undefined;
  return {
    text: why ?? `That didn’t go through: ${trouble(e)}. You can try again.`,
    bad: true,
    tx: e instanceof TransactionFailedError ? e.hash : undefined,
    late,
  };
}

/** One decimal, rounded down: "18.3". */
const about = (stroops: bigint) => xlm((stroops / 1_000_000n) * 1_000_000n);

/** What an account has in a market or, once that has settled, what became of it. */
export function holding(p: Position | undefined, m?: Market): string {
  const parts = [p?.yes ? `${xlm(p.yes)} XLM on YES` : "", p?.no ? `${xlm(p.no)} XLM on NO` : ""].filter(Boolean);
  if (!p || parts.length === 0) return "";
  const bets = parts.join(" and ");
  const is = m && verdictOf(m);
  if (!m || is === "WAIT") return `You have ${bets}.`;
  if (p.claimed) return `You collected ${about(payout(m, p))} XLM.`;
  return is === "VOID" ? `You had ${bets}. Everyone gets their stake back.` : `You had ${bets}, and ${is} won.`;
}

/** What the two bars say together, from the percentages as shown. */
export function gap(first: number, later: number, version: string): string {
  const [a, b] = [Math.round(first), Math.round(later)];
  const name = version.toLowerCase();
  if (a === b) return `Both versions stand at ${a}% YES. With real money, a gap between the bars would be the market’s forecast of the revision.`;
  const points = Math.abs(a - b);
  return `YES stands at ${a}% on the first print and ${b}% on the ${name}. With real money, that gap of ${points} ${points === 1 ? "point" : "points"} would be the market’s forecast of the revision.`;
}

function ContestRow({
  contest: { record, version, releasedAt },
  seen,
  position,
  open,
  out,
  doing,
  busy,
  said,
  href,
  slope,
  onBet,
  onSettle,
  onCollect,
}: {
  contest: Contest;
  seen: Seen;
  /** The visitor's own position. */
  position?: Position;
  open: boolean;
  /** Whether the figure's release time has passed. */
  out: boolean;
  doing?: string;
  busy: boolean;
  said?: Said;
  href: (tx: string) => string | undefined;
  slope: boolean;
  onBet: (side: SideTag) => void;
  onSettle: () => void;
  onCollect: () => void;
}) {
  const { around, to } = useHandover<HTMLParagraphElement>();
  const { market } = seen;
  const is = market && verdictOf(market);
  const yes = market && Math.round(chance(market));
  const due = market && position ? owed(market, position) : 0n;
  const last = said?.late?.(seen) ?? said;
  const mine = last?.enough?.(seen) ? "" : holding(position, market);
  const side = (s: SideTag) => (
    <Button className="button next-bet" off={busy} onClick={() => onBet(s)}>
      <strong>Bet {s.toUpperCase()}</strong>
      <span>{market ? `${xlm(BET)} pays ${about(pays(market, s))} XLM now` : `${xlm(BET)} XLM`}</span>
    </Button>
  );
  return (
    <article className="next-row" aria-label={`${version}, market ${record.id}`} {...around}>
      <div className="next-name">
        <h3>{version}</h3>
        <p className="quiet">Out {utc(releasedAt)}</p>
      </div>
      {open ? side("Yes") : <Stamp is={is} failed={seen.failed} />}
      {yes === undefined ? (
        <div className="odds" role="img" aria-label="The odds haven’t been read" />
      ) : (
        <div className="odds" role="img" aria-label={`YES ${yes}%, NO ${100 - yes}%`}>
          <span className="odds-yes" style={{ width: `${chance(market!)}%` }}>
            {yes}%
          </span>
          <span className="odds-no">{100 - yes}%</span>
        </div>
      )}
      {open ? (
        side("No")
      ) : due > 0n ? (
        <Button className="button next-bet" off={busy} onClick={onCollect}>
          <strong>Collect</strong>
          <span>{about(due)} XLM</span>
        </Button>
      ) : is === "WAIT" && out ? (
        <Button className="button button-line next-bet" off={busy} onClick={onSettle}>
          <strong>Settle</strong>
          <span>Anyone can</span>
        </Button>
      ) : (
        <span />
      )}
      {slope && <i className="next-slope" aria-hidden="true" />}
      <p className="next-mine" role="status" {...to}>
        {doing ?? (
          <>
            {last && <span className={last.bad ? "is-bad" : undefined}>{last.text}</span>}{" "}
            {last?.tx && href(last.tx) && <Ext href={href(last.tx)}>See it on testnet</Ext>} {mine}
            {seen.failed && !last && " The contract couldn’t be read just now."}
          </>
        )}
      </p>
    </article>
  );
}

/** Two markets on one coming figure: one pays on the first print, the other on the next version. */
export function Next({ deployment, now, chainFor = marketChain }: { deployment?: Deployment; now: bigint; chainFor?: (d: Deployment) => MarketChain }) {
  const pairs = useMemo(() => (deployment ? nextPairs(deployment) : []), [deployment]);
  const chain = useMemo(() => (deployment && pairs.length ? chainFor(deployment) : undefined), [deployment, pairs, chainFor]);
  const [picked, setPicked] = useState(() => startWith(pairs, Number(now)));
  const [account, setAccount] = useState(openAccount);
  const [seen, setSeen] = useState<Record<number, Seen>>({});
  const [work, setWork] = useState<{ id: number; text: string }>();
  const [said, setSaid] = useState<Record<number, Said>>({});
  const box = useRef<HTMLElement>(null);
  /** The account on the page. It can change while a call is under way. */
  const shown = useRef<string>(undefined);
  /** Reads can come back out of order; an older one never replaces a newer one. */
  const reads = useRef({ asked: 0, running: 0, shown: {} as Record<number, number> });
  const pair: Pair | undefined = pairs[picked] ?? pairs[0];

  const look = useCallback(
    async (ids: readonly number[], user: string | undefined) => {
      if (!chain) return;
      const n = ++reads.current.asked;
      reads.current.running++;
      await Promise.all(
        ids.map(async (id) => {
          const put = (s: (old: Seen) => Seen) => {
            if (n < (reads.current.shown[id] ?? 0)) return;
            reads.current.shown[id] = n;
            setSeen((all) => ({ ...all, [id]: s(all[id] ?? {}) }));
          };
          try {
            const [market, position] = await Promise.all([chain.market(BigInt(id)), user ? chain.position(BigInt(id), user) : undefined]);
            put(() => ({ market, position, of: user }));
          } catch (e) {
            trouble(e);
            put((old) => ({ ...old, failed: true }));
          }
        }),
      );
      reads.current.running--;
    },
    [chain],
  );

  const user = account?.publicKey();
  useEffect(() => {
    shown.current = user;
    if (!pair) return;
    const ids = pair.contests.map((c) => c.record.id);
    void look(ids, user);
    const t = setInterval(() => {
      const at = box.current?.getBoundingClientRect();
      const visible = document.visibilityState === "visible" && at && at.bottom > 0 && at.top < window.innerHeight;
      // With the network down a read takes longer than the interval.
      if (visible && reads.current.running === 0) void look(ids, user);
    }, EVERY_MS);
    return () => clearInterval(t);
  }, [pair, user, look]);

  // While the page is open, a link to an account can be opened in this tab, or another tab can make one.
  useEffect(() => {
    const onHash = () => {
      if (!linksAccount(window.location.hash)) return;
      setAccount((old) => openAccount() ?? old);
      setSaid({});
    };
    const onStorage = () => setAccount((old) => old ?? openAccount());
    window.addEventListener("hashchange", onHash);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("hashchange", onHash);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  if (!deployment || !pair || !chain) return null;
  const ex = explorer(deployment);
  const open = Number(now) < pair.closesAt;
  const anyOpen = pairs.some((p) => Number(now) < p.closesAt);
  const [first, later] = pair.contests;
  const pools = (c: Contest) => seen[c.record.id]?.market;
  const chances = pair.contests.flatMap((c) => (pools(c) ? chance(pools(c)!) : []));
  const both = chances.length === 2;
  const settled = pair.contests.filter((c) => (pools(c)?.state.tag ?? "Open") !== "Open").length;
  const kept = keptAccount()?.publicKey();

  /** Runs one action with the visitor's account, made and funded first if it has to be. */
  const act = async (id: number, what: Deed, call: (kp: Keypair) => Promise<Said>, late: (now: Seen, was?: Position) => Said | undefined) => {
    // Another tab may have made an account since this one was opened.
    const known = account ?? openAccount();
    const kp = known ?? Keypair.random();
    const pk = kp.publicKey();
    let was: Position | undefined;
    let result: Said;
    setWork({ id, text: known ? DOING[what] : "Making your test account…" });
    try {
      if (!known) keepAccount(kp);
      [was] = await Promise.all([chain.position(BigInt(id), pk).catch(() => undefined), chain.fund(pk)]);
      setAccount((old) => old ?? kp);
      setWork({ id, text: DOING[what] });
      result = await call(kp);
    } catch (e) {
      result = failed(e, what, (now) => late(now, was));
    }
    // If the visitor has opened another account's link in the meantime, this isn't about the account on the page.
    if (!shown.current || shown.current === pk) setSaid((old) => ({ ...old, [id]: result }));
    setWork(undefined);
    await look([id], shown.current ?? pk);
  };

  const bet = (id: number, side: SideTag) => {
    const only = { yes: side === "Yes" ? BET : 0n, no: side === "No" ? BET : 0n };
    const done: Said = {
      text: `You bet ${xlm(BET)} XLM on ${side.toUpperCase()}.`,
      enough: ({ market, position: p }) => market?.state.tag === "Open" && p?.yes === only.yes && p.no === only.no,
    };
    const staked = (p: Position | undefined) => (side === "Yes" ? p?.yes : p?.no);
    return act(
      id,
      "bet",
      async (kp) => ({ ...done, tx: await chain.bet(kp, BigInt(id), { tag: side, values: undefined }, BET) }),
      (now, was) => {
        const [before, after] = [staked(was), staked(now.position)];
        return before !== undefined && after !== undefined && after > before ? done : undefined;
      },
    );
  };
  const settle = (id: number) =>
    act(
      id,
      "settle",
      async (kp) => ({ text: "You settled this market.", tx: await chain.settle(kp, BigInt(id)) }),
      (now) => (now.market && now.market.state.tag !== "Open" ? { text: "This market has settled." } : undefined),
    );
  const collect = (id: number) => {
    const enough = ({ position }: Seen) => position?.claimed === true;
    return act(
      id,
      "claim",
      async (kp) => {
        const { amount, tx } = await chain.claim(kp, BigInt(id));
        return { text: `You collected ${about(amount)} XLM.`, tx, enough };
      },
      (now) => (enough(now) ? { text: holding(now.position, now.market), enough } : undefined),
    );
  };

  const visitors = pair.contests.reduce((t, c) => {
    const m = pools(c);
    const ours = c.record.bets.reduce((s, b) => s + BigInt(b.amount), 0n);
    return m ? t + m.yes_pool + m.no_pool - ours : t;
  }, 0n);
  const start = first.record.bets[0] ? xlm(first.record.bets[0].amount) : "0";

  return (
    <section id="next" className="band" aria-labelledby="next-h" ref={box}>
      <div className="wrap">
        <div className="say">
          <h2 id="next-h">{anyOpen ? "Now bet on a number that isn’t out yet" : "One number, a market on each version"}</h2>
          <p>
            The US publishes each of these figures and revises it a month later. {pair.kalshi ? <Ext href={pair.kalshi}>Kalshi</Ext> : "Kalshi"}{" "}
            takes real money on the first version only. Here each version has its own market, on {deployment.network}.{" "}
            {anyOpen
              ? "You don’t need a wallet: your first bet makes a test account in this browser."
              : `Betting has closed.${settled < 2 ? " Once a version is final on the oracle, anyone can settle its market." : ""}`}
          </p>
        </div>

        <div className="segments" role="group" aria-label="Figure">
          {pairs.map((p, i) => (
            <button key={p.question} type="button" aria-pressed={p === pair} onClick={() => setPicked(i)}>
              {p.figure.series === PAYEMS ? "Jobs" : "GDP growth"}, {monthDay(p.contests[0].releasedAt)}
            </button>
          ))}
        </div>
        <p className="question">{pair.question}</p>

        <div className="next-board" style={both ? ({ "--first": `${chances[0]}%`, "--later": `${chances[1]}%` } as CSSProperties) : undefined}>
          {pair.contests.map((c) => (
            <ContestRow
              key={c.record.id}
              contest={c}
              seen={seen[c.record.id] ?? {}}
              position={seen[c.record.id]?.of === user ? seen[c.record.id]?.position : undefined}
              open={open}
              out={Number(now) * 1000 >= Date.parse(c.releasedAt)}
              doing={work?.id === c.record.id ? work.text : undefined}
              busy={work !== undefined}
              said={said[c.record.id]}
              href={ex.tx}
              slope={both && c === first}
              onBet={(side) => void bet(c.record.id, side)}
              onSettle={() => void settle(c.record.id)}
              onCollect={() => void collect(c.record.id)}
            />
          ))}
        </div>
        <p className="next-gap">
          {both
            ? settled === 0 && gap(chances[0]!, chances[1]!, later.version)
            : pair.contests.some((c) => seen[c.record.id]?.failed)
              ? ""
              : "Reading the odds from the two markets…"}
        </p>

        <ul className="next-facts">
          <li>
            <strong>{open ? `Betting closes in ${until(pair.closesAt - Number(now))}` : "Betting is closed"}</strong> {utc(pair.closesAt)}, a
            minute before the first print.
          </li>
          <li>
            <strong>Winners share the pool</strong> Every later bet changes what yours pays. Each market settles on its own version, and
            anyone can settle it. If that version never reaches the oracle, it refunds everyone a week after the release.
          </li>
          <li>
            <strong>The odds started even</strong> The first {start} XLM on each side is ours.{" "}
            {visitors > 0n ? `Visitors have added ${xlm(visitors)} XLM.` : "It is all test money."}
          </li>
          {pair.figure.series === PAYEMS ? (
            <li>
              <strong>{pair.figure.note!.lead}</strong> {pair.figure.note!.text}
            </li>
          ) : (
            settled < 2 && (
              <li>
                <strong>These two may refund</strong> From January, BEA publishes this release only as a web page, and it isn’t known what
                the Commerce Department will hash. Without a hash that matches BEA’s file, nothing is recorded.
              </li>
            )
          )}
        </ul>

        {account && (
          <p className="next-account">
            {kept === user
              ? "This browser keeps your test account"
              : kept
                ? "This browser keeps another test account. This one came with your link:"
                : "This browser won’t store your test account"}{" "}
            <Ext href={ex.account(account.publicKey())}>
              <Hash value={account.publicKey()} chars={6} />
            </Ext>
            . {kept === user && "Safari deletes it a week after your last click here. "}Save{" "}
            <a href={accountLink(account)}>the link to it</a> (<Copy text={accountLink(account)} label="copy" />){" "}
            {kept ? "to be sure that you can collect" : "before you close this tab, or you can’t collect"}. It works on any device, and
            whoever has it can use the account.
          </p>
        )}
      </div>
    </section>
  );
}
