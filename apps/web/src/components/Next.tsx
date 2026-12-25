import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { Market, Position, Side } from "@first-print/bindings/market";
import { ContractCallError } from "@first-print/chain/tx";
import { Keypair } from "@stellar/stellar-sdk";
import { explorer } from "../config";
import { PAYEMS, xlm, type Deployment } from "../data";
import { BET, accountLink, chance, keepAccount, nextPairs, openAccount, owed, pays, type Contest, type Pair } from "../next";
import { marketChain, type MarketChain } from "../open-market";
import { Copy, Ext, Hash, Stamp, day, utc } from "./ui";

/** How often the pools are read again while the section is on screen, so that a bet from elsewhere shows up. */
const EVERY_MS = 12_000;

type SideTag = Side["tag"];
interface Seen {
  market?: Market;
  position?: Position;
  error?: string;
}
type Doing = "account" | "bet" | "settle" | "claim";
interface Said {
  text: string;
  bad?: boolean;
  tx?: string;
}

const DOING: Record<Doing, string> = {
  account: "Making your test account…",
  bet: "Placing the bet…",
  settle: "Asking the contract to settle…",
  claim: "Collecting…",
};
/** The contract's refusals that a visitor can run into, in words. */
const REFUSED: Record<string, string> = {
  BettingClosed: "Betting on this market is closed.",
  NotReady: "Not yet. The oracle has no final figure for this version, and the deadline hasn’t passed.",
  NothingToClaim: "This account has nothing to collect here.",
  AlreadyClaimed: "This account has already collected.",
};

/** One decimal, rounded down: "18.3". */
const about = (stroops: bigint) => xlm((stroops / 1_000_000n) * 1_000_000n);

/** "14 days", "5 hours" or "12 minutes" from now. */
export function until(seconds: number): string {
  const [n, unit] = seconds >= 172_800 ? [seconds / 86_400, "day"] : seconds >= 7_200 ? [seconds / 3_600, "hour"] : [seconds / 60, "minute"];
  const whole = Math.max(1, Math.floor(n));
  return `${whole} ${unit}${whole === 1 ? "" : "s"}`;
}

export function holding(p: Position | undefined): string {
  const parts = [p?.yes ? `${xlm(p.yes)} XLM on YES` : "", p?.no ? `${xlm(p.no)} XLM on NO` : ""].filter(Boolean);
  return parts.length ? `You have ${parts.join(" and ")}.` : "";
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
  open,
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
  open: boolean;
  doing?: { what: Doing; side?: SideTag };
  busy: boolean;
  said?: Said;
  href: (tx: string) => string | undefined;
  slope: boolean;
  onBet: (side: SideTag) => void;
  onSettle: () => void;
  onCollect: () => void;
}) {
  const staked = (side: SideTag) => record.bets.filter((b) => b.side === side).reduce((t, b) => t + BigInt(b.amount), 0n);
  const pools = seen.market ?? { yes_pool: staked("Yes"), no_pool: staked("No") };
  const yes = chance(pools);
  const state = seen.market?.state;
  const due = seen.market && seen.position ? owed(seen.market, seen.position) : 0n;
  const side = (s: SideTag) => (
    <button type="button" className="button next-bet" disabled={busy} onClick={() => onBet(s)}>
      <strong>Bet {s.toUpperCase()}</strong>
      <span>
        {xlm(BET)} pays {about(pays(pools, s))} XLM
      </span>
    </button>
  );
  const word = !state || state.tag === "Open" ? "WAIT" : state.tag === "Void" ? "VOID" : state.values[0].tag.toUpperCase();
  return (
    <article className="next-row" aria-label={`${version}, market ${record.id}`}>
      <div className="next-name">
        <h3>{version}</h3>
        <p className="quiet">Out {utc(releasedAt)}</p>
      </div>
      {open ? side("Yes") : <Stamp is={word.toLowerCase() as "wait" | "void" | "yes" | "no"}>{word}</Stamp>}
      <div className="odds" role="img" aria-label={`YES ${Math.round(yes)}%, NO ${100 - Math.round(yes)}%`}>
        <span className="odds-yes" style={{ width: `${yes}%` }}>
          {Math.round(yes)}%
        </span>
        <span className="odds-no">{100 - Math.round(yes)}%</span>
      </div>
      {open ? (
        side("No")
      ) : due > 0n ? (
        <button type="button" className="button next-bet" disabled={busy} onClick={onCollect}>
          <strong>Collect</strong>
          <span>{about(due)} XLM</span>
        </button>
      ) : word === "WAIT" ? (
        <button type="button" className="button button-line next-bet" disabled={busy} onClick={onSettle}>
          <strong>Settle</strong>
          <span>Anyone can</span>
        </button>
      ) : (
        <span />
      )}
      {slope && <i className="next-slope" aria-hidden="true" />}
      <p className={`next-mine ${said?.bad ? "is-bad" : ""}`} role="status">
        {doing ? (
          DOING[doing.what]
        ) : (
          <>
            {said?.text ?? holding(seen.position)} {said?.tx && <Ext href={href(said.tx)}>See it on testnet</Ext>}
            {seen.error && !said && `The contract couldn’t be read: ${seen.error}`}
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
  const [picked, setPicked] = useState(0);
  const [account, setAccount] = useState(openAccount);
  const [kept, setKept] = useState(true);
  const [seen, setSeen] = useState<Record<number, Seen>>({});
  const [work, setWork] = useState<{ id: number; what: Doing; side?: SideTag }>();
  const [said, setSaid] = useState<Record<number, Said>>({});
  const box = useRef<HTMLElement>(null);
  /** Reads can come back out of order; an older one never replaces a newer one. */
  const reads = useRef({ asked: 0, shown: {} as Record<number, number> });
  const pair: Pair | undefined = pairs[picked];

  const look = useCallback(
    async (ids: readonly number[], user: string | undefined) => {
      if (!chain) return;
      const n = ++reads.current.asked;
      await Promise.all(
        ids.map(async (id) => {
          const put = (s: (old: Seen) => Seen) => {
            if (n < (reads.current.shown[id] ?? 0)) return;
            reads.current.shown[id] = n;
            setSeen((all) => ({ ...all, [id]: s(all[id] ?? {}) }));
          };
          try {
            const [market, position] = await Promise.all([chain.market(BigInt(id)), user ? chain.position(BigInt(id), user) : undefined]);
            put(() => ({ market, position }));
          } catch (e) {
            put((old) => ({ ...old, error: (e as Error).message }));
          }
        }),
      );
    },
    [chain],
  );

  const user = account?.publicKey();
  useEffect(() => {
    if (!pair) return;
    const ids = pair.contests.map((c) => c.record.id);
    void look(ids, user);
    const t = setInterval(() => {
      const at = box.current?.getBoundingClientRect();
      if (document.visibilityState === "visible" && at && at.bottom > 0 && at.top < window.innerHeight) void look(ids, user);
    }, EVERY_MS);
    return () => clearInterval(t);
  }, [pair, user, look]);

  if (!deployment || !pair || !chain) return null;
  const ex = explorer(deployment);
  const open = Number(now) < pair.closesAt;
  const [first, later] = pair.contests;
  const pools = (c: Contest) => seen[c.record.id]?.market;
  const chances = pair.contests.map((c) => (pools(c) ? chance(pools(c)!) : 50)) as [number, number];

  /** Runs one action with the visitor's account, made and funded first if it has to be. */
  async function act(id: number, side: SideTag | undefined, action: (kp: Keypair, step: (what: Doing) => void) => Promise<Said>) {
    const step = (what: Doing) => setWork({ id, what, side });
    step("account");
    const kp = account ?? Keypair.random();
    try {
      if (!account) setKept(keepAccount(kp));
      await chain!.fund(kp.publicKey());
      setAccount(kp);
      const result = await action(kp, step);
      setSaid((old) => ({ ...old, [id]: result }));
    } catch (e) {
      const why = e instanceof ContractCallError ? REFUSED[e.contractError] : undefined;
      setSaid((old) => ({ ...old, [id]: { text: why ?? `That didn’t go through: ${(e as Error).message}. You can try again.`, bad: true } }));
    }
    await look([id], kp.publicKey());
    setWork(undefined);
  }

  const bet = (id: number, side: SideTag) =>
    act(id, side, async (kp, step) => {
      step("bet");
      const tx = await chain.bet(kp, BigInt(id), { tag: side, values: undefined }, BET);
      return { text: `You bet ${xlm(BET)} XLM on ${side.toUpperCase()}.`, tx };
    });
  const settle = (id: number) =>
    act(id, undefined, async (kp, step) => {
      step("settle");
      return { text: "You settled this market.", tx: await chain.settle(kp, BigInt(id)) };
    });
  const collect = (id: number) =>
    act(id, undefined, async (kp, step) => {
      step("claim");
      const { amount, tx } = await chain.claim(kp, BigInt(id));
      return { text: `You collected ${about(amount)} XLM.`, tx };
    });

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
          <h2 id="next-h">Now bet on a number that isn’t out yet</h2>
          <p>
            The US publishes each of these figures and revises it a month later. {pair.kalshi ? <Ext href={pair.kalshi}>Kalshi</Ext> : "Kalshi"}{" "}
            takes real money on the first version only. Here each version has its own market, on {deployment.network}. You don’t need a
            wallet: your first bet makes a test account in this browser.
          </p>
        </div>

        <div className="segments" role="group" aria-label="Figure">
          {pairs.map((p, i) => (
            <button key={p.question} type="button" aria-pressed={p === pair} onClick={() => setPicked(i)}>
              {p.figure.series === PAYEMS ? "Jobs" : "GDP growth"}, {day(p.contests[0].releasedAt).replace(/, \d{4}$/, "")}
            </button>
          ))}
        </div>
        <p className="question">{pair.question}</p>

        <div className="next-board" style={{ "--first": `${chances[0]}%`, "--later": `${chances[1]}%` } as CSSProperties}>
          {pair.contests.map((c) => (
            <ContestRow
              key={c.record.id}
              contest={c}
              seen={seen[c.record.id] ?? {}}
              open={open}
              doing={work?.id === c.record.id ? work : undefined}
              busy={work !== undefined}
              said={said[c.record.id]}
              href={ex.tx}
              slope={c === first}
              onBet={(side) => void bet(c.record.id, side)}
              onSettle={() => void settle(c.record.id)}
              onCollect={() => void collect(c.record.id)}
            />
          ))}
        </div>
        <p className="next-gap">{gap(chances[0], chances[1], later.version)}</p>

        <ul className="next-facts">
          <li>
            <strong>{open ? `Betting closes in ${until(pair.closesAt - Number(now))}` : "Betting is closed"}</strong> {utc(pair.closesAt)}, a
            minute before the first print.
          </li>
          <li>
            <strong>Winners share the pool</strong> Each market settles on its own version. If that version never reaches the oracle, it
            refunds everyone a week after the release. Anyone can settle it.
          </li>
          <li>
            <strong>The odds started even</strong> The first {start} XLM on each side is ours.{" "}
            {visitors > 0n ? `Visitors have added ${xlm(visitors)} XLM.` : "It is all test money."}
          </li>
          <li>
            {pair.figure.series === PAYEMS ? (
              <>
                <strong>{pair.figure.note!.lead.replace(/\.$/, "")}</strong> {pair.figure.note!.text}
              </>
            ) : (
              <>
                <strong>These two may refund</strong> From January, BEA publishes this release only as a web page, and it isn’t known what
                the Commerce Department will hash. Without a hash that matches BEA’s file, nothing is recorded.
              </>
            )}
          </li>
        </ul>

        {account && (
          <p className="next-account">
            {kept ? "This browser keeps your test account" : "This browser won’t store your test account"}{" "}
            <Ext href={ex.account(account.publicKey())}>
              <Hash value={account.publicKey()} chars={6} />
            </Ext>
            . To collect on another device, <Copy text={accountLink(account)} label="copy a link to it" />. Whoever has the link can use
            the account.
          </p>
        )}
      </div>
    </section>
  );
}
