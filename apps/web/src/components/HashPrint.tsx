import { useEffect, useRef } from "react";
import { hashPrint } from "../hash-print";

/** The two inks of styles/base.css, and the one they make where both print. */
const PLATE = { file: "#ff542e", memo: "#0e52ff", both: "#0e1b2e" };
const SLIDE_MS = 750;

/** One plate, drawn once off screen, so sliding it costs two image copies a frame. */
function plate(hash: string, colour: string, px: number, line: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = c.height = px;
  const ctx = c.getContext("2d")!;
  const r = px / 2;
  ctx.strokeStyle = colour;
  ctx.lineWidth = line;
  ctx.lineJoin = "round";
  ctx.beginPath();
  for (const l of hashPrint(hash)) {
    for (let i = 0; i < l.length; i += 2) {
      const x = r + l[i]! * r;
      const y = r + l[i + 1]! * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
  }
  ctx.stroke();
  return c;
}

/**
 * The rosette of a document's hash. `memo` is the hash Commerce posted (blue plate) and `file` the
 * hash of the bytes at hand (red plate). When `file` arrives it slides over the memo: equal hashes
 * line up into one ink print, different ones stay two colours. The text next to it always says the
 * same thing.
 */
export function HashPrint({ memo, file, size }: { memo?: string; file?: string; size: number }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    // jsdom has no canvas.
    if (!canvas || typeof CanvasRenderingContext2D === "undefined") return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const ratio = Math.min(3, window.devicePixelRatio || 1);
    const px = Math.round(size * ratio);
    const line = Math.max(0.62, size / 330) * ratio;
    canvas.width = canvas.height = px;
    const under = memo ? plate(memo, PLATE.memo, px, line) : undefined;
    const over = file ? plate(file, PLATE.file, px, line) : undefined;
    // Smooth edges multiply to purple, so a finished match is drawn once more in the ink itself.
    const both = memo && memo === file ? plate(memo, PLATE.both, px, line) : undefined;

    /** `off` is 1 when the red plate is away and 0 when it lies in place. */
    const draw = (off: number) => {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
      ctx.clearRect(0, 0, px, px);
      if (off === 0 && both) {
        ctx.drawImage(both, 0, 0);
        return;
      }
      if (under) ctx.drawImage(under, 0, 0);
      if (!over) return;
      ctx.globalCompositeOperation = "multiply";
      ctx.globalAlpha = 1 - off * 0.7;
      ctx.translate(px / 2 + off * px * 0.16, px / 2 - off * px * 0.1);
      ctx.rotate(off * 0.22);
      ctx.drawImage(over, -px / 2, -px / 2);
    };

    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (!over || !under || still) {
      draw(0);
      return;
    }
    let frame = 0;
    let start: number | undefined;
    const tick = (now: number) => {
      start ??= now;
      const t = Math.min(1, (now - start) / SLIDE_MS);
      draw((1 - t) ** 3);
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    draw(1);
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [memo, file, size]);

  if (!memo && !file)
    return <span className="hash-print none" style={{ width: size }} aria-hidden="true" />;
  return (
    <canvas
      ref={ref}
      className="hash-print"
      style={{ width: size }}
      width={size}
      height={size}
      aria-hidden="true"
    />
  );
}
