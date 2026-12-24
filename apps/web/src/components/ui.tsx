import type { ReactNode } from "react";
import type { Check } from "../verify";

export function Ext({ href, children }: { href: string | undefined; children: ReactNode }) {
  if (!href) return <span>{children}</span>;
  return (
    <a href={href} target="_blank" rel="noreferrer">
      {children}
      <span aria-hidden="true">{"\u00a0↗"}</span>
    </a>
  );
}

/** A hash shown short, with the full value on hover and selectable. */
export function Hash({ value, chars = 10 }: { value: string; chars?: number }) {
  const short = value.length > chars * 2 ? `${value.slice(0, chars)}…${value.slice(-4)}` : value;
  return (
    <code className="hash" title={value}>
      {short}
    </code>
  );
}

export type Tone = "good" | "bad" | "warn" | "neutral" | "info";

export function Badge({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}

export function Checks({ checks }: { checks: readonly Check[] }) {
  return (
    <ul className="checks">
      {checks.map((c, i) => (
        <li key={i} className={c.ok === false ? "bad" : c.ok ? "good" : "info"}>
          <span className="mark" aria-hidden="true">
            {c.ok === false ? "❌" : c.ok ? "✅" : "➖"}
          </span>
          <span>
            <strong>{c.check}</strong> <span className="detail">{c.detail}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

export function utc(t: string | number | bigint): string {
  const d = typeof t === "string" ? new Date(t) : new Date(Number(t) * 1000);
  return `${d.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}
