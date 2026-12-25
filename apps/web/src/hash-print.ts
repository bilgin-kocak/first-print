/**
 * A picture of a SHA-256: an engraved rosette, like the ones on banknotes, whose curves are set by
 * the hash's 32 bytes. One file always gives the same rosette, and a file with one byte changed
 * gives a different one, because its hash shares nothing with the first. It helps the eye. The
 * checks themselves compare the hashes.
 */

/** x0, y0, x1, y1, … of one closed line, in a circle of radius 1. */
type Line = readonly number[];

const TURN = Math.PI * 2;
const POINTS = 320;
/** Middle and half-width of the three woven bands, outside first. */
const BANDS = [
  [0.74, 0.2],
  [0.47, 0.15],
  [0.25, 0.1],
] as const;

function closed(radiusAt: (angle: number) => number, points = POINTS): number[] {
  const line: number[] = [];
  for (let i = 0; i <= points; i++) {
    const t = (i / points) * TURN;
    const r = radiusAt(t);
    line.push(r * Math.cos(t), r * Math.sin(t));
  }
  return line;
}

export function hashPrint(hash: string): Line[] {
  if (!/^[0-9a-f]{64}$/i.test(hash)) throw new Error(`not a SHA-256: ${hash}`);
  const byte = (i: number) => parseInt(hash.slice(i * 2, i * 2 + 2), 16);
  /** A byte as a number from 0 to 1. */
  const part = (i: number) => byte(i) / 255;
  const lines: Line[] = [];

  BANDS.forEach(([middle, half], k) => {
    const o = k * 9;
    const waves = 5 + (byte(o) % (14 - 2 * k));
    const swells = 2 + (byte(o + 1) % 7);
    const strands = 7 + (byte(o + 2) % 4);
    const height = half * (0.55 + 0.35 * part(o + 3));
    const swell = 0.25 + 0.5 * part(o + 4);
    const bendAt = part(o + 5) * TURN;
    const swellAt = part(o + 6) * TURN;
    const radius = middle + (part(o + 7) - 0.5) * 0.04;
    const bend = half * (part(o + 8) - 0.5) * 0.5;
    for (let i = 0; i < strands; i++) {
      const shift = (i / strands) * TURN;
      lines.push(
        closed((t) => {
          const size = 0.72 * (1 + swell * Math.sin(swells * t + swellAt));
          return (
            radius +
            height * size * Math.sin(waves * t + shift) +
            bend * Math.cos(swells * t + bendAt)
          );
        }),
      );
    }
  });

  const petals = 3 + (byte(27) % 6);
  const reach = 0.05 + 0.05 * part(28);
  const rings = 4 + (byte(29) % 3);
  for (let i = 0; i < rings; i++) {
    const shift = ((i / rings) * TURN) / petals + part(30) * TURN + part(31);
    lines.push(
      closed((t) => (reach / 2) * (1 + Math.abs(Math.sin((petals * t) / 2 + shift))), 160),
    );
  }
  return lines;
}
