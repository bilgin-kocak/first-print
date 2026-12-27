import type { Market, Side } from "@first-print/bindings/market";
import type { Deeds } from "../deeds";
import type { Figure } from "../figures";
import { oneLine, utc, xlm } from "../format";
import { BET, about, chance, holding, owed, pays, type Contest } from "../next";
import type { Seen } from "../pools";
import { settledOn, verdictOf } from "../question";
import { Button, Ext, Stamp, useHandover } from "./ui";

/** Both pools as one bar. */
function Odds({ market }: { market?: Market }) {
  if (!market) return <div className="odds" role="img" aria-label="The odds haven’t been read" />;
  const yes = Math.round(chance(market));
  return (
    <div className="odds" role="img" aria-label={`YES ${yes}%, NO ${100 - yes}%`}>
      <span className="odds-yes" style={{ width: `${chance(market)}%` }}>
        {yes}%
      </span>
      <span className="odds-no">{100 - yes}%</span>
    </div>
  );
}

/** One of the two markets: its odds, what the visitor can do in it now, and what became of that. */
export function ContestRow({
  contest: { record, version, releasedAt, about: roughly },
  figure,
  seen,
  user,
  open,
  due,
  slope,
  deeds,
  href,
}: {
  contest: Contest;
  figure: Figure;
  seen: Seen;
  /** The visitor's account. */
  user?: string;
  /** Whether it still takes bets. */
  open: boolean;
  /** Whether it can be settled by now, if all went as usual. */
  due: boolean;
  /** Whether a line leads from its bar to the one below. */
  slope: boolean;
  deeds: Deeds;
  href: (tx: string) => string | undefined;
}) {
  const { around, to } = useHandover<HTMLParagraphElement>();
  // What the account before this one had here says nothing about this one.
  const own: Seen = seen.of === user ? seen : { ...seen, position: undefined };
  const { market, position } = own;
  const { work } = deeds;
  const busy = work !== undefined;
  const is = market && verdictOf(market);
  const won = market && position ? owed(market, position) : 0n;
  const on = market && settledOn(market);
  const said = deeds.said[record.id];
  const last = said?.late?.(own) ?? said;
  const mine = last?.enough?.(own) ? "" : holding(position, market);
  const side = (s: Side["tag"]) => (
    <Button className="button next-bet" off={busy} onClick={() => deeds.bet(record.id, s)}>
      <strong>Bet {s.toUpperCase()}</strong>
      <span>
        {market ? `${xlm(BET)} pays ${about(pays(market, s))} XLM now` : `${xlm(BET)} XLM`}
      </span>
    </Button>
  );
  return (
    <article className="next-row" aria-label={`${version}, market ${record.id}`} {...around}>
      <div className="next-name">
        <h3>{version}</h3>
        <p className="quiet">
          {on
            ? `Settled on ${oneLine(figure.value(on[0]))}, out ${utc(on[2])}`
            : `Out ${roughly ? "about " : ""}${utc(releasedAt)}`}
        </p>
      </div>
      {open ? side("Yes") : <Stamp is={is} failed={seen.failed} />}
      <Odds market={market} />
      {open ? (
        side("No")
      ) : won > 0n && said?.did !== "collect" ? (
        <Button className="button next-bet" off={busy} onClick={() => deeds.collect(record.id)}>
          <strong>Collect</strong>
          <span>{about(won)} XLM</span>
        </Button>
      ) : is === "WAIT" && due && said?.did !== "settle" ? (
        <Button
          className="button button-line next-bet"
          off={busy}
          onClick={() => deeds.settle(record.id)}
        >
          <strong>Settle</strong>
          <span>Anyone can</span>
        </Button>
      ) : (
        <span />
      )}
      {slope && <i className="next-slope" aria-hidden="true" />}
      <p className="next-mine" role="status" {...to}>
        {work?.id === record.id ? (
          work.text
        ) : (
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
