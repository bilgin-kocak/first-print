import { useMemo, useRef, useState } from "react";
import { periodDay } from "@first-print/core";
import { settledOutcome } from "@first-print/chain/records";
import { useAction } from "../action";
import { explorer } from "../config";
import type { Deployment, MarketRecord } from "../data";
import { TOMORROW } from "../figures";
import { labelName, monthDay, span, xlm } from "../format";
import { marketChain, type MarketChain } from "../market-chain";
import type { Pair } from "../next";
import { useTestAccount } from "../test-account";
import {
  checkReports,
  dayPairs,
  pastDays,
  useBetDays,
  type Day,
  type ReportCheck,
} from "../weather";
import { Board, type Standing } from "./Board";
import { Button, Ext, Section, Segments, Stamp } from "./ui";

/** How many of the last days are in the table, and how long a lost bet on one is shown. */
const SHOWN = 7;

/** Our markets wait three days for a report, from the beginning of the day. */
const LATEST = 4 * 86_400;

const dayName = (period: number) => monthDay(periodDay(period)! / 1000);

/** What to know before betting. */
function WeatherFacts({ pair, visitors, now }: Standing & { pair: Pair; now: number }) {
  const [start] = pair.contests[0].record.bets;
  return (
    <ul className="next-facts">
      <li>
        <strong>
          {now < pair.closesAt
            ? `Betting closes in ${span(pair.closesAt - now)}`
            : "Betting is closed"}
        </strong>{" "}
        {now < pair.closesAt ? "It ends" : "It ended"} at midnight in New York, before the day
        begins.
      </li>
      <li>
        <strong>Come back the day after</strong> Each market settles by itself, usually within three
        hours of its report, and the winners collect their share of the pool here. Without a report
        that can be read, everyone gets their stake back.
      </li>
      <li>
        <strong>The odds started even</strong> The line is the weather service’s forecast. The first{" "}
        {start ? xlm(start.amount) : "0"} XLM on each side is ours.{" "}
        {visitors > 0n ? `Visitors have added ${xlm(visitors)} XLM.` : "It is all test money."}
      </li>
      <li>
        <strong>Weather is attested-only</strong> The weather service posts no hash of its reports.
        Two of our three keys sign each figure, and your browser can compare it with the report.
      </li>
    </ul>
  );
}

/** What one market paid on, or that it still waits. */
function Outcome({ m, tx }: { m: MarketRecord; tx: (hash: string) => string | undefined }) {
  const is = settledOutcome(m);
  if (!is) return <Stamp is="WAIT">Waits</Stamp>;
  const stamp = <Stamp is={is} />;
  return m.settle?.tx ? <Ext href={tx(m.settle.tx)}>{stamp}</Ext> : stamp;
}

/** A day that has begun: each report, what the market on it paid, and the check of both. */
function DayRow({ day, deployment, now }: { day: Day; deployment: Deployment; now: number }) {
  const { busy, failed, run } = useAction();
  const [checked, setChecked] = useState<ReportCheck>();
  const { tx } = explorer(deployment);
  const { period, reports, pair } = day;
  const [line] = pair?.contests.map((c) => c.record.threshold) ?? [];
  const cell = (label: string, i: 0 | 1) => {
    const v = reports.find((r) => r.label === label);
    const market = pair?.contests[i].record;
    // Without a report in time the market refunds everyone, and nothing records it later.
    const over =
      (market && settledOutcome(market) === "VOID") ||
      now >= (market?.resolve_by ?? periodDay(period)! / 1000 + LATEST);
    return (
      <td data-label={labelName(label)}>
        <span className="day-figure">
          {v ? (
            <Ext href={v.source_url}>{TOMORROW.value(BigInt(v.value))}</Ext>
          ) : over ? (
            "None"
          ) : (
            "Not yet"
          )}
        </span>
        {market && <Outcome m={market} tx={tx} />}
      </td>
    );
  };
  const said = busy ? undefined : (failed ?? checked?.text);
  const does = busy ? "Checking…" : "Check in your browser";
  return (
    <tr>
      <th scope="row">{dayName(period)}</th>
      <td data-label="Question">
        {line ? `Warmer than ${TOMORROW.threshold(Number(line))}?` : "No market"}
      </td>
      {cell("EVENING", 0)}
      {cell("MORNING", 1)}
      <td className="day-check">
        {reports.length > 0 && (
          <Button
            className="button button-line button-small"
            off={busy}
            aria-label={`${does}: the reports of ${dayName(period)}`}
            onClick={() =>
              void run(async () => {
                setChecked(undefined);
                setChecked(await checkReports(deployment, reports));
              }, "Not checked: the reports or the oracle couldn’t be read. Try again.")
            }
          >
            {does}
          </Button>
        )}
        <span role="status" className={failed || checked?.ok === false ? "is-bad" : "quiet"}>
          {said}
        </span>
      </td>
    </tr>
  );
}

/**
 * New York's next days: a market on the evening's report and one on the next morning's, for anyone
 * to bet on, and what became of the days before.
 */
export function Weather({
  deployment,
  now: clock,
  chainFor = marketChain,
}: {
  deployment?: Deployment;
  now: bigint;
  chainFor?: (d: Deployment) => MarketChain;
}) {
  const now = Number(clock);
  const pairs = useMemo(() => (deployment ? dayPairs(deployment) : []), [deployment]);
  const open = pairs.filter((p) => now < p.closesAt);
  const over = pairs.filter((p) => now >= p.closesAt);
  const { user } = useTestAccount();
  const chain = useMemo(
    () => (deployment && pairs.length ? chainFor(deployment) : undefined),
    [deployment, pairs, chainFor],
  );
  const { days: mine, failed } = useBetDays(chain, over, user);
  // It stays on the day it opened with, so that no click lands in another day's market.
  const [picked, setPicked] = useState(() => (open[0] ?? pairs.at(-1))?.period);
  const box = useRef<HTMLElement>(null);

  const recent = over.slice(-SHOWN);
  const shown = pairs.filter((p) => {
    if (now < p.closesAt || p.period === picked) return true;
    const bet = mine.get(p.period);
    return bet === "lost" ? recent.includes(p) : bet !== undefined;
  });
  const name = (p: Pair) => {
    if (now < p.closesAt) return dayName(p.period);
    const bet = mine.get(p.period);
    const is = bet === "won" ? "collect" : bet ? "your bet" : "closed";
    return `${dayName(p.period)}, ${is}`;
  };
  const pair = shown.find((p) => p.period === picked) ?? shown[0];
  const days = deployment ? pastDays(deployment, now).slice(0, SHOWN) : [];
  if (!deployment || !pair) return null;

  return (
    <Section
      id="weather"
      title={
        open.length
          ? "Bet on tomorrow’s high in New York"
          : "New York’s high, a market on each report"
      }
      say={
        <>
          The weather service reports each day’s high that evening and again the next morning, and
          the two don’t always agree. So each report has its own market, on {deployment.network}.{" "}
          {open.length > 0 &&
            "New ones open every day. You don’t need a wallet: your first bet makes a test account in this browser."}
        </>
      }
      ref={box}
    >
      <Segments
        aria-label="Day"
        options={shown}
        chosen={pair}
        name={name}
        onChoose={(p) => setPicked(p.period)}
      />
      <p className="quiet" role="status">
        {failed && "Some of your earlier bets couldn’t be read. Trying again."}
      </p>
      <Board
        deployment={deployment}
        pair={pair}
        now={now}
        part="weather"
        chainFor={chainFor}
        box={box}
      >
        {(standing) => <WeatherFacts pair={pair} now={now} {...standing} />}
      </Board>
      {days.length > 0 && (
        <table className="days">
          <caption>The last days, with every report and what it paid</caption>
          <thead>
            <tr>
              <th scope="col">Day</th>
              <th scope="col">Question</th>
              <th scope="col">Evening report</th>
              <th scope="col">Morning report</th>
              <th scope="col">Check it</th>
            </tr>
          </thead>
          <tbody>
            {days.map((d) => (
              <DayRow key={d.period} day={d} deployment={deployment} now={now} />
            ))}
          </tbody>
        </table>
      )}
    </Section>
  );
}
