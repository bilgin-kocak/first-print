/**
 * Bets on numbers that aren't out yet. Each question has two markets: one pays on the first version
 * of its number, the other on the next one.
 */
import { useMemo, useRef, useState } from "react";
import { betPairs, isDay, opensWith } from "../bets";
import type { Deployment } from "../data";
import { monthDay } from "../format";
import { marketChain, type MarketChain } from "../market-chain";
import type { Pair } from "../next";
import { useTestAccount } from "../test-account";
import { dayName, pastDays, useBetDays } from "../weather";
import { Board } from "./Board";
import { Heat } from "./Heat";
import { NextFacts } from "./Next";
import { Section, Segments } from "./ui";
import { LastDays, WeatherFacts } from "./Weather";

/** How many of the last days are in the table, and how long a lost bet on one is offered. */
const SHOWN = 7;

export function Bets({
  deployment,
  now: clock,
  chainFor = marketChain,
}: {
  deployment?: Deployment;
  now: bigint;
  /** Tests pass a market contract in memory. */
  chainFor?: (d: Deployment) => MarketChain;
}) {
  const now = Number(clock);
  const pairs = useMemo(() => betPairs(deployment), [deployment]);
  const isOpen = (p: Pair) => now < p.closesAt;
  const over = pairs.filter((p) => isDay(p) && !isOpen(p));
  const { user } = useTestAccount();
  const chain = useMemo(
    () => (deployment && pairs.some(isDay) ? chainFor(deployment) : undefined),
    [deployment, pairs, chainFor],
  );
  const { days: mine, failed } = useBetDays(chain, over, user);
  // It stays on the pair it opened with, so that no click lands in another day's market.
  const [picked, setPicked] = useState(() => opensWith(pairs, now, window.location.hash));
  const box = useRef<HTMLElement>(null);

  const recent = over.slice(-SHOWN);
  const shown = pairs.filter((p) => {
    if (!isDay(p) || isOpen(p) || p === picked) return true;
    const bet = mine.get(p.period);
    return bet === "lost" ? recent.includes(p) : bet !== undefined;
  });
  const pair = shown.find((p) => p === picked) ?? shown[0];
  if (!deployment || !pair) return null;

  const name = (p: Pair) => {
    if (!isDay(p)) return `${p.figure.name}, ${monthDay(p.contests[0].releasedAt)}`;
    const day = `New York’s high, ${dayName(p.period)}`;
    if (isOpen(p)) return day;
    const bet = mine.get(p.period);
    return `${day}, ${bet === "won" ? "collect" : bet ? "your bet" : "closed"}`;
  };
  const open = pairs.filter(isOpen);
  const days = pastDays(deployment, now).slice(0, SHOWN);

  return (
    <Section
      id="bets"
      title={
        open.length > 0
          ? "Bet on a number that isn’t out yet"
          : "One number, a market on each version"
      }
      say={
        <>
          Each of these numbers comes out twice. So each question has two markets on{" "}
          {deployment.network}: one pays on the first version, the other on the next one.{" "}
          {open.some(isDay) && "New York’s open every day."}{" "}
          {open.length > 0
            ? "You don’t need a wallet: your first bet makes a test account in this browser."
            : "Betting has closed."}
        </>
      }
      ref={box}
    >
      <Segments
        aria-label="Bet on"
        options={shown}
        chosen={pair}
        name={name}
        onChoose={setPicked}
      />
      <p className="quiet" role="status">
        {failed && "Some of your earlier bets couldn’t be read. Trying again."}
      </p>
      <Board
        deployment={deployment}
        pair={pair}
        now={now}
        part={isDay(pair) ? "weather" : "next"}
        chainFor={chainFor}
        box={box}
      >
        {(standing) =>
          isDay(pair) ? (
            <WeatherFacts deployment={deployment} pair={pair} now={now} {...standing} />
          ) : (
            <NextFacts pair={pair} now={now} {...standing} />
          )
        }
      </Board>
      {days.length > 0 && (
        <div className="folds">
          <LastDays days={days} deployment={deployment} now={now} />
          <Heat />
        </div>
      )}
    </Section>
  );
}
