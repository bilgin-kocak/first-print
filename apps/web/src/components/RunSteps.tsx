import type { ReactNode } from "react";
import type { explorer } from "../config";
import type { Step, Steps } from "../run";
import { Ext, Icon } from "./ui";

const MARKS = {
  todo: "waiting",
  doing: "running",
  done: "passed",
  failed: "failed",
} as const satisfies Record<Step["state"], string>;

/** How a run ended: `children` if it went well, or what stopped it. */
export function RunEnd({ run, children }: { run?: Steps; children: ReactNode }) {
  return (
    <div className="demo-result" role="status">
      {children}
      {run?.error && (
        <p>
          <Icon mark="failed" /> The run stopped: {run.error}. Only test money was involved. You can
          start it again.
        </p>
      )}
    </div>
  );
}

/** The steps of a run on testnet, each with links to its transactions. */
export function RunSteps<Id extends string>({
  steps,
  titles,
  notes = {},
  accounts,
  ex,
}: {
  steps: ReadonlyArray<Step<Id>>;
  titles: Record<Id, string>;
  /** What to say at a step besides its title. */
  notes?: Partial<Record<Id, ReactNode>>;
  /** The accounts that the first step made: what to call them, and their addresses. */
  accounts: ReadonlyArray<[name: string, address: string | undefined]>;
  ex: ReturnType<typeof explorer>;
}) {
  return (
    <ol className="run-steps">
      {steps.map((s, i) => (
        <li key={s.id} className={`step-${s.state}`}>
          <Icon mark={MARKS[s.state]} />
          <span>{titles[s.id]}</span>
          {notes[s.id] && <span className="run-note">{notes[s.id]}</span>}
          {s.txs.some((t) => t.lost) && (
            <span className="run-note">
              A try can fail when two visitors do this at the same moment, so it tries again.
            </span>
          )}
          <span className="run-links">
            {i === 0 &&
              accounts.map(
                ([name, address]) =>
                  address && (
                    <Ext key={name} href={ex.account(address)}>
                      {name}
                    </Ext>
                  ),
              )}
            {s.txs.map((t) => (
              <Ext key={t.hash} href={ex.tx(t.hash)}>
                {t.label}
              </Ext>
            ))}
          </span>
        </li>
      ))}
    </ol>
  );
}
