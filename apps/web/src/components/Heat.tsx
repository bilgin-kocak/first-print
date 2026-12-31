import { formatPeriod } from "@first-print/core";
import { REPO_URL } from "../config";
import { TOMORROW } from "../figures";
import { HOUSTON_RUN, PAID_ANOTHER, POLYMARKET_WEATHER, US_HIGHS } from "../heat";
import { Ext, Fold } from "./ui";

/** On a phone each cell says which column it is in. */
const COLUMNS = ["First full report", "On record now", "Kalshi paid", "The record is in"] as const;

/**
 * The days whose high was corrected after Kalshi had paid on it, and what the rules of both big
 * markets say about that (`pnpm fetch:evidence weather`).
 */
export function Heat() {
  const degrees = (high: number) => TOMORROW.value(high);
  const days = [...PAID_ANOTHER].sort((a, b) => b.period - a.period);
  return (
    <Fold
      id="heat"
      title={`In July 2026 Houston’s high was corrected ${HOUSTON_RUN.days} days in a row`}
      say="What was paid, and what the record says now"
    >
      <p className="fold-say">
        The evening report comes before the day is over: of {US_HIGHS.days} daily highs in{" "}
        {US_HIGHS.cities} US cities since {US_HIGHS.since}, {US_HIGHS.changed} were different in the
        next morning’s report. That one, the first full report, is almost always right: of{" "}
        {US_HIGHS.recorded}, {US_HIGHS.changedLater} were different in the climate record
        afterwards. On these {days.length} days Kalshi had already paid another range than the one
        the record is in now. It paid on the figure of the time, as its rules say.
      </p>
      <table className="days">
        <thead>
          <tr>
            <th scope="col">Day</th>
            {COLUMNS.map((name) => (
              <th key={name} scope="col">
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {days.map((d) => (
            <tr key={`${d.city} ${d.period}`}>
              <th scope="row">
                {d.city}, {formatPeriod(d.period)}
              </th>
              <td data-label={COLUMNS[0]}>{degrees(d.morning)}</td>
              <td data-label={COLUMNS[1]}>{degrees(d.record)}</td>
              <td data-label={COLUMNS[2]}>
                <Ext href={d.kalshi.source_url}>{d.kalshi.paid}</Ext>
              </td>
              <td data-label={COLUMNS[3]}>{d.kalshi.record_is_in}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="fold-end">
        Polymarket’s rule for a day’s temperature is a sentence that people have to apply: “
        {POLYMARKET_WEATHER.sentence}” On First Print the version is a parameter of the contract.{" "}
        <Ext href={`${REPO_URL}/blob/main/docs/EVIDENCE.md#bets-on-the-weather`}>The sources</Ext>
      </p>
    </Fold>
  );
}
