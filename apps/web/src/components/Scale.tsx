import type { CSSProperties } from "react";
import type { Figure } from "../figures";
import { CMP_WORDS, holds, type Cmp, type KnownValue } from "../question";

/**
 * Width of the slider's handle in px, as in styles/try-it.css. Its centre never reaches the ends of
 * the track.
 */
const THUMB = 28;

/**
 * Heights for the labels of marks at these fractions of the scale, in ascending order. Labels of
 * neighbours would overlap, so they stand like flags, each starting at its own stem and lower than
 * the one before it: no stem crosses a label. A phone needs that sooner than a wide screen.
 */
export function flags(at: readonly number[]): {
  spacing: "" | "close" | "crowded";
  tiers: number[];
} {
  const gaps = at.slice(1).map((x, i) => x - at[i]!);
  const nearest = Math.min(1, ...gaps);
  const tiers = at.map(() => 0);
  for (let i = gaps.length - 1; i >= 0; i--) if (gaps[i]! < 0.45) tiers[i] = tiers[i + 1]! + 1;
  return { spacing: nearest < 0.3 ? "crowded" : nearest < 0.45 ? "close" : "", tiers };
}

/**
 * The versions of one period on a line, with the threshold as the handle that splits it into NO and
 * YES.
 */
export function Scale({
  figure,
  known,
  threshold,
  cmp,
  onChange,
}: {
  figure: Figure;
  known: readonly KnownValue[];
  threshold: number;
  cmp: Cmp;
  onChange: (t: number) => void;
}) {
  const values = known.map((k) => k.value);
  const min = Math.floor((Math.min(...values) - figure.room) / figure.step) * figure.step;
  const max = Math.ceil((Math.max(...values) + figure.room) / figure.step) * figure.step;
  const at = (v: number) => {
    const f = Math.min(1, Math.max(0, (v - min) / (max - min)));
    return `calc(${THUMB / 2}px + (100% - ${THUMB}px) * ${f.toFixed(4)})`;
  };
  const marks = [...new Set(values)].sort((a, b) => a - b);
  const { spacing, tiers } = flags(marks.map((v) => (v - min) / (max - min)));
  return (
    <div
      className={`scale ${spacing}`}
      style={{ "--at": at(threshold), "--steps": Math.max(0, ...tiers) } as CSSProperties}
    >
      <div className="marks" aria-hidden="true">
        {marks.map((v, i) => (
          <span
            key={v}
            className={`mark ${holds(BigInt(v), cmp, BigInt(threshold)) ? "is-yes" : "is-no"}`}
            style={{ left: at(v), "--tier": tiers[i] } as CSSProperties}
          >
            <span className="mark-label">
              {known
                .filter((k) => k.value === v)
                .map((k) => figure.short[k.label] ?? k.label)
                .join(", ")}{" "}
              <strong>{figure.value(v)}</strong>
            </span>
          </span>
        ))}
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={figure.step}
        value={threshold}
        aria-label="Threshold"
        aria-valuetext={`${CMP_WORDS[cmp]} ${figure.threshold(threshold)}`}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <div className="scale-ends" aria-hidden="true">
        <span>Left of the handle: NO</span>
        <span>Right of it: YES</span>
      </div>
    </div>
  );
}
