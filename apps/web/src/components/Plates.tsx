import { FIGURES } from "../figures";

/** Units of the font to pull the big figures together. */
const TRACKING = -90;

interface Setting {
  marks: Array<{ x: number; d: string }>;
  box: [number, number, number, number];
}

/** Places each figure of "3.4%" next to the last. Undefined when the outlines lack a character. */
export function setFigures(text: string): Setting | undefined {
  const s: Setting = { marks: [], box: [Infinity, Infinity, -Infinity, -Infinity] };
  let x = 0;
  for (const c of text) {
    const f = FIGURES[c];
    if (!f) return undefined;
    s.marks.push({ x, d: f.d });
    s.box = [
      Math.min(s.box[0], x + f.box[0]),
      Math.min(s.box[1], f.box[1]),
      Math.max(s.box[2], x + f.box[2]),
      Math.max(s.box[3], f.box[3]),
    ];
    x += f.w + TRACKING;
  }
  return s.marks.length ? s : undefined;
}

/**
 * Two printings of one number on the same spot: `first` from the red plate, `second` from the blue one. Where both
 * plates print, the inks make the page's navy. `alone` lifts the other plate. The text beside it carries the values.
 */
export function Plates({ first, second, alone }: { first: string; second: string; alone?: "first" | "second" }) {
  const a = setFigures(first);
  const b = setFigures(second);
  if (!a || !b) return null;
  const [left, top] = [Math.min(a.box[0], b.box[0]), Math.min(a.box[1], b.box[1])];
  const [right, bottom] = [Math.max(a.box[2], b.box[2]), Math.max(a.box[3], b.box[3])];
  return (
    <svg
      className="plates"
      data-alone={alone}
      viewBox={`${left} ${top} ${right - left} ${bottom - top}`}
      aria-hidden="true"
      focusable="false"
    >
      {[a, b].map((s, i) => (
        <g key={i} className={i === 0 ? "plate plate-first" : "plate plate-second"}>
          {s.marks.map((m, j) => (
            <path key={j} d={m.d} transform={`translate(${m.x} 0)`} />
          ))}
        </g>
      ))}
    </svg>
  );
}
