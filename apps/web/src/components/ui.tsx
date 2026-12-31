import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ReactNode,
  type Ref,
} from "react";
import type { Verdict } from "../question";

/** A part of the page: its heading, a paragraph beside it and what follows. */
export function Section({
  id,
  title,
  say,
  tint,
  ink,
  ref,
  children,
}: {
  id: string;
  title: ReactNode;
  say: ReactNode;
  tint?: boolean;
  /** White on dark. */
  ink?: boolean;
  ref?: Ref<HTMLElement>;
  children?: ReactNode;
}) {
  return (
    <section
      id={id}
      className={`band ${tint ? "tint" : ink ? "ink" : ""}`}
      aria-labelledby={`${id}-h`}
      ref={ref}
    >
      <div className="wrap">
        <div className="say">
          <h2 id={`${id}-h`}>{title}</h2>
          <p>{say}</p>
        </div>
        {children}
      </div>
    </section>
  );
}

export function Ext({ href, children }: { href: string | undefined; children: ReactNode }) {
  if (!href) return <span>{children}</span>;
  return (
    <a href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  );
}

/** A hash shown short. The whole of it shows on hover. */
export function Hash({ value, chars = 10 }: { value: string; chars?: number }) {
  const short = value.length > chars * 2 ? `${value.slice(0, chars)}…${value.slice(-4)}` : value;
  return <code title={value}>{short}</code>;
}

/** One line in a list of facts (`dl`). Without a value there is no line. */
export function Fact({
  name,
  bad,
  children,
}: {
  name: string;
  bad?: boolean;
  children: ReactNode;
}) {
  if (!children) return null;
  return (
    <>
      <dt>{name}</dt>
      <dd className={bad ? "is-bad" : undefined}>{children}</dd>
    </>
  );
}

/**
 * A button that keeps the keyboard's focus while it can't be pressed. One with `disabled` would
 * lose it.
 */
export function Button({
  off,
  onClick,
  className = "button",
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { off?: boolean }) {
  return (
    <button
      {...rest}
      type="button"
      className={className}
      aria-disabled={off || undefined}
      onClick={off ? undefined : onClick}
    />
  );
}

/** Buttons in a row, one of which is chosen. */
export function Segments<T>({
  options,
  chosen,
  name,
  look,
  off,
  onChoose,
  ...label
}: {
  options: readonly T[];
  chosen: T | undefined;
  /** What an option's button says. No two say the same. */
  name: (option: T) => string;
  /** A class for an option's button. */
  look?: (option: T) => string;
  off?: boolean;
  onChoose: (option: T) => void;
} & ({ "aria-label": string } | { "aria-labelledby": string })) {
  return (
    <div className="segments" role="group" {...label}>
      {options.map((o) => (
        <Button
          key={name(o)}
          className={look?.(o) ?? ""}
          aria-pressed={o === chosen}
          off={off}
          onClick={() => onChoose(o)}
        >
          {name(o)}
        </Button>
      ))}
    </div>
  );
}

/**
 * Hands the keyboard's focus on when the button that has it is replaced by text. Otherwise the next
 * Tab starts at the top of the page. `around` goes on the element that holds both, `to` on the
 * text.
 */
export function useHandover<T extends HTMLElement>() {
  const target = useRef<T>(null);
  const inside = useRef(false);
  useLayoutEffect(() => {
    if (!inside.current || document.activeElement !== document.body) return;
    inside.current = false;
    target.current?.focus();
  });
  return {
    around: {
      onFocus: () => void (inside.current = true),
      onBlur: () => void (inside.current = false),
    },
    to: { ref: target, tabIndex: -1 },
  };
}

/**
 * Brings what a click has just added to the page onto the screen, and once more when it has
 * `ended`, unless the visitor has moved on by then.
 */
export function useReveal<T extends HTMLElement>(ended = false) {
  const added = useRef<T>(null);
  useEffect(() => {
    const card = added.current;
    if (!card) return;
    const { top, bottom } = card.getBoundingClientRect();
    if (!ended || (bottom > 0 && top < window.innerHeight))
      card.scrollIntoView({ block: "nearest" });
  }, [ended]);
  return added;
}

export type Tone = "good" | "bad" | "warn" | "neutral" | "info";

/** What the oracle or a market says about its state: a coloured mark and the words. */
export function Status({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`status status-${tone}`}>{children}</span>;
}

/** A contract that gave no answer. */
export function Unread({ what, why }: { what: string; why: string }) {
  return (
    <p className="read-failed">
      <Status tone="warn">
        {what} couldn’t be read just now: {why}
      </Status>
    </p>
  );
}

/**
 * The outcome of a question: red is NO, blue is YES, yellow has no value yet. Where outcomes have
 * words of their own (Cases.tsx), red is the one on the first figure and blue the one on the later.
 * Without an outcome it shows that one is on its way, or that it couldn't be read.
 */
export function Stamp({
  is,
  failed,
  children = is ?? (failed ? "?" : "…"),
}: {
  is?: Verdict;
  failed?: boolean;
  children?: ReactNode;
}) {
  return <span className={`stamp ${is ? `stamp-${is.toLowerCase()}` : ""}`}>{children}</span>;
}

/**
 * A long story or a record, closed until someone wants it, or `open` from the start. A link to its
 * id opens it (links.ts).
 */
export function Fold({
  id,
  title,
  say,
  open,
  children,
}: {
  id: string;
  title: string;
  say: ReactNode;
  open?: boolean;
  children: ReactNode;
}) {
  return (
    <details id={id} className="fold" open={open}>
      <summary>
        <h3>{title}</h3>
        <span>{say}</span>
      </summary>
      <div className="fold-body">{children}</div>
    </details>
  );
}

type Mark = "passed" | "failed" | "skipped" | "waiting" | "running";

const SHAPES: Partial<Record<Mark, string>> = {
  passed: "M3.5 8.5 6.7 11.7 12.5 4.8",
  failed: "M4.2 4.2 11.8 11.8 M11.8 4.2 4.2 11.8",
  skipped: "M4 8 12 8",
};

export function Icon({ mark }: { mark: Mark }) {
  return (
    <svg className={`icon icon-${mark}`} viewBox="0 0 16 16" role="img" aria-label={mark}>
      {SHAPES[mark] ? <path d={SHAPES[mark]} /> : <circle cx="8" cy="8" r="5" />}
    </svg>
  );
}

/** Hashes in a sentence, set as code. */
const withHashes = (text: string) =>
  text.split(/\b([0-9a-f]{64})\b/).map((part, i) => (i % 2 ? <code key={i}>{part}</code> : part));

/** One line of a check. `ok` is null where it couldn't be made, and missing until somebody asks. */
interface CheckLine {
  ok?: boolean | null;
  check: string;
  detail?: ReactNode;
}

const markOf = ({ ok }: CheckLine): Mark =>
  ok === undefined ? "waiting" : ok === null ? "skipped" : ok ? "passed" : "failed";

/** What was checked, line by line. */
export function Checks({ checks }: { checks: readonly CheckLine[] }) {
  return (
    <ul className="checks">
      {checks.map((c, i) => (
        <li key={i}>
          <Icon mark={markOf(c)} />
          <span>
            <strong>{c.check}</strong>{" "}
            <span className="detail">
              {typeof c.detail === "string" ? withHashes(c.detail) : c.detail}
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Copies `text`. The label answers for two seconds, so the visitor sees that it
 * worked. `of` says what is copied to someone who hears the button on its own.
 */
export function Copy({ text, label, of }: { text: string; label: string; of?: string }) {
  const [said, setSaid] = useState<string>();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  async function copy() {
    let word = "Copied";
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      word = "Couldn’t copy";
    }
    setSaid(word);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setSaid(undefined), 2000);
  }
  return (
    <button
      type="button"
      className="copy"
      aria-label={of && `${said ?? label}: ${of}`}
      onClick={() => void copy()}
    >
      {said ?? label}
    </button>
  );
}

/** A command to copy into a terminal. */
export function Terminal({ title, command }: { title: string; command: string }) {
  return (
    <div className="terminal">
      <p>
        <span>{title}</span>
        <Copy text={command} label="Copy command" of={title} />
      </p>
      <pre className="code" tabIndex={0} role="region" aria-label={title}>
        <code>{command}</code>
      </pre>
    </div>
  );
}
