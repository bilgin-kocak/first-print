import { useState, type PointerEvent } from "react";
import { JUMP, LINE, READINGS, RECORDED, REPORTED, celsius } from "../paris";

/** The chart's lower and upper edge, in degrees. */
const LOW = 6;
const HIGH = 24;
const LAST = READINGS.length - 1;
/** Every sixth hour has its time under the chart. */
const TIMES = [0, 12, 24, 36];

const up = (degrees: number) => `${((degrees - LOW) / (HIGH - LOW)) * 100}%`;
const along = (i: number) => `${(i / LAST) * 100}%`;
const degrees = (tenths: bigint) => Number(tenths) / 10;
const points = (from: number, to: number) =>
  READINGS.slice(from, to + 1)
    .map((r, i) => `${from + i},${HIGH - r.degrees}`)
    .join(" ");

/** The airport's temperature that day, one report every half hour, beside the official record. */
export function Evening() {
  const [picked, setPicked] = useState(JUMP);
  const shown = READINGS[picked]!;

  function pick(e: PointerEvent<HTMLDivElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    const i = Math.round(((e.clientX - box.left) / box.width) * LAST);
    setPicked(Math.min(LAST, Math.max(0, i)));
  }

  return (
    <figure className="evening">
      <figcaption>
        <span>Charles de Gaulle airport, a report every half hour, Paris time</span>
        <strong>
          {shown.at} {shown.degrees}
          {"\u00a0"}°C
        </strong>
      </figcaption>
      <div
        className="evening-plot"
        onPointerMove={pick}
        onPointerDown={pick}
        onPointerLeave={() => setPicked(JUMP)}
      >
        {[10, 15].map((n) => (
          <span key={n} className="evening-grid" style={{ bottom: up(n) }} aria-hidden="true">
            <span>{n}°</span>
          </span>
        ))}
        <span className="evening-line" style={{ bottom: up(degrees(LINE)) }}>
          <span>
            Our test bet: {celsius(LINE)} <span className="evening-more">or more</span>
          </span>
        </span>
        <span
          className="evening-line evening-record"
          style={{ bottom: up(degrees(RECORDED.value)) }}
        >
          <span>Official record: {celsius(RECORDED.value)}</span>
        </span>
        <svg viewBox={`0 0 ${LAST} ${HIGH - LOW}`} preserveAspectRatio="none" aria-hidden="true">
          <polyline points={points(0, LAST)} />
          <polyline className="evening-jump" points={points(JUMP - 1, JUMP + 1)} />
        </svg>
        <span
          className="evening-peak"
          style={{ left: along(JUMP), bottom: up(degrees(REPORTED.value)) }}
        >
          <strong>{celsius(REPORTED.value)}</strong> at {READINGS[JUMP]!.at}
          <span className="evening-more">, in one report</span>
        </span>
        <i
          className={picked === JUMP ? "evening-dot is-jump" : "evening-dot"}
          style={{ left: along(picked), bottom: up(shown.degrees) }}
        />
        <input
          className="over-chart"
          type="range"
          min={0}
          max={LAST}
          value={picked}
          onChange={(e) => setPicked(Number(e.target.value))}
          aria-label="The airport’s reports of that day"
          aria-valuetext={`${shown.at}, ${shown.degrees} °C`}
        />
      </div>
      <div className="evening-times" aria-hidden="true">
        {TIMES.map((i) => (
          <span key={i} style={{ left: along(i) }}>
            {READINGS[i]!.at}
          </span>
        ))}
      </div>
    </figure>
  );
}
