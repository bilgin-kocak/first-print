/** Bets on New York's next high: what to know before one, and what became of the days before. */
import { useState } from "react";
import { periodDay } from "@first-print/core";
import { settledOutcome } from "@first-print/chain/records";
import { useAction } from "../action";
import { explorer } from "../config";
import type { Deployment, MarketRecord } from "../data";
import { TOMORROW } from "../figures";
import { labelName, span, xlm } from "../format";
import type { Pair } from "../next";
import { checkReports, dayName, type Day, type ReportCheck } from "../weather";
import type { Standing } from "./Board";
import { Button, Ext, Fold, Stamp } from "./ui";

/** Our markets wait three days for a report, from the beginning of the day. */
const LATEST = 4 * 86_400;

/** What to know before betting. */
export function WeatherFacts({
  deployment,
  pair,
  visitors,
  now,
}: Standing & { deployment: Deployment; pair: Pair; now: number }) {
  const [start] = pair.contests[0].record.bets;
  const keys = deployment.attestors;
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
        <strong>Come back the day after</strong> An hourly job settles each market, usually within
        three hours of its report, and the winners collect their share of the pool here. Without a
        report that can be read, everyone gets their stake back.
      </li>
      <li>
        <strong>The odds started even</strong> The line is the weather service’s forecast. The first{" "}
        {start ? xlm(start.amount) : "0"} XLM on each side is ours.{" "}
        {visitors > 0n ? `Later bets have added ${xlm(visitors)} XLM.` : "It is all test money."}
      </li>
      <li>
        <strong>Weather is attested-only</strong> The weather service posts no hash of its reports.{" "}
        {keys && `${keys.threshold} of our ${keys.public_keys_hex.length} keys sign each figure. `}
        Your browser can compare it with the report.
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
      <td>{line ? `Warmer than ${TOMORROW.threshold(Number(line))}?` : "No market"}</td>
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

/** The days that have begun, with every report and what it paid. */
export function LastDays({
  days,
  deployment,
  now,
}: {
  days: readonly Day[];
  deployment: Deployment;
  now: number;
}) {
  return (
    <Fold
      id="days"
      title="The last days in New York"
      say="What each report said, and what its market paid"
    >
      <table className="days">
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
    </Fold>
  );
}
