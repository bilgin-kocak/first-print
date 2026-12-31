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

function Now<Id extends string>({
  run: { steps },
  at,
  titles,
}: {
  run: Steps<Id>;
  at: number;
  titles: Record<Id, string>;
}) {
  return (
    <p>
      <Icon mark="running" /> Step {at + 1} of {steps.length}: {titles[steps[at]!.id]}
    </p>
  );
}

/**
 * What a demo is doing, right under its button, where the visitor looks: `children` before the
 * first run, then each step, and at the end the `result` or what stopped it.
 */
export function RunStatus<Id extends string>({
  run,
  titles,
  result,
  children,
}: {
  run?: Steps<Id>;
  titles: Record<Id, string>;
  /** Nothing until the run has one. */
  result: ReactNode;
  children: ReactNode;
}) {
  const at = run ? run.steps.findIndex((s) => s.state !== "done") : -1;
  return (
    <div className="run-status" role="status">
      {run?.error ? (
        <p>
          <Icon mark="failed" /> The run stopped: {run.error}. Only test money was involved. You can
          start it again.
        </p>
      ) : (
        result || (run && at >= 0 ? <Now run={run} at={at} titles={titles} /> : children)
      )}
    </div>
  );
}

/**
 * Moves the page so that a run can be watched. If the stage stands below the button, as on a phone,
 * the button goes to the top, with its status and the stage under it. Otherwise the whole demo
 * comes into view.
 */
export function follow(button: Element | null, stage: Element | null): void {
  if (!button || !stage) return;
  const below = stage.getBoundingClientRect().top >= button.getBoundingClientRect().bottom;
  if (below) button.scrollIntoView({ block: "start" });
  else stage.parentElement?.scrollIntoView({ block: "nearest" });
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
