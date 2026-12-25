/** The contracts keep whole numbers. These write them the way people read them. */

/** An amount with `scale` decimals: 43 at scale 1 → "4.3", -3 → "-0.3". */
export function scaled(value: string | bigint, scale: number): string {
  const v = BigInt(value);
  const digits = (v < 0n ? -v : v).toString().padStart(scale + 1, "0");
  const point = digits.length - scale;
  return `${v < 0n ? "-" : ""}${digits.slice(0, point)}${scale > 0 ? `.${digits.slice(point)}` : ""}`;
}

/**
 * Stroops as XLM (1 XLM = 10^7 stroops), without trailing zeros: 1200000000 → "120", 13239 →
 * "0.0013239".
 */
export function xlm(stroops: string | bigint): string {
  return scaled(stroops, 7).replace(/\.?0+$/, "");
}

/** 14603540 → "14.6 million". */
export function millions(n: number): string {
  return `${(n / 1e6).toFixed(1)} million`;
}

/** 268528576723 → "268.5 billion". */
export function billions(n: number): string {
  return `${(n / 1e9).toFixed(1)} billion`;
}

/** An amount that its source gives in millions of US dollars: "2190536" → "$2.19 trillion". */
export function trillions(usdMillions: string): string {
  return `$${(Number(usdMillions) / 1e6).toFixed(2)} trillion`;
}

/** A part of a whole, rounded down, so that 999 of 1,000 never reads as all of it: "99.9%". */
export function percent(part: number, whole: number): string {
  return `${(Math.floor((1000 * part) / whole) / 10).toFixed(1)}%`;
}
