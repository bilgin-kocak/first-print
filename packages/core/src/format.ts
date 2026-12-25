/** The contracts keep whole numbers. These write them the way people read them. */

/** An amount with `scale` decimals: 43 at scale 1 → "4.3", -3 → "-0.3". */
export function scaled(value: string | bigint, scale: number): string {
  const v = BigInt(value);
  const digits = (v < 0n ? -v : v).toString().padStart(scale + 1, "0");
  const point = digits.length - scale;
  return `${v < 0n ? "-" : ""}${digits.slice(0, point)}${scale > 0 ? `.${digits.slice(point)}` : ""}`;
}

/** Stroops as XLM (1 XLM = 10^7 stroops), without trailing zeros: 1200000000 → "120", 13239 → "0.0013239". */
export function xlm(stroops: string | bigint): string {
  return scaled(stroops, 7).replace(/\.?0+$/, "");
}
