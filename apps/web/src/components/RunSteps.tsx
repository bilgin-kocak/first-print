import { useEffect, useState, type ReactNode } from "react";
import type { AidChain } from "../aid-chain";
import type { explorer } from "../config";
import type { Transfer } from "../horizon";
import type { Step, Steps } from "../run";
import { Ext, Icon } from "./ui";

const MARKS = {
  todo: "waiting",
  doing: "running",
  done: "passed",
  failed: "failed",
} as const satisfies Record<Step["state"], string>;

/** No step of a run takes this long unless testnet is slow or can't be reached. */
export const SLOW_MS = 20_000;

/** Says so when a step takes long. The calls try again for a minute or more before they give up. */
export function Slow({ steps }: { steps: readonly Step[] }) {
  const doing = steps.find((s) => s.state === "doing")?.id;
  const [slow, setSlow] = useState<string>();
  useEffect(() => {
    if (doing === undefined) return;
    const t = setTimeout(() => setSlow(doing), SLOW_MS);
    return () => clearTimeout(t);
  }, [doing]);
  if (doing === undefined || slow !== doing) return null;
  return (
    <p className="run-slow">Testnet is slow right now. It keeps trying, so stay on this page.</p>
  );
}

/** What a payment moved, read back from another server than the one that took it. */
export function ReadBack({
  tx,
  chain,
  names,
}: {
  tx: string;
  chain: Pick<AidChain, "transfers">;
  /** What to call the accounts that the money went to. */
  names: ReadonlyArray<[name: string, address: string | undefined]>;
}) {
  const [moved, setMoved] = useState<Transfer[]>();
  useEffect(() => {
    let gone = false;
    chain.transfers(tx).then(
      (m) => {
        if (!gone) setMoved(m);
      },
      // The link to the transaction still stands beside it.
      (e: unknown) => console.warn(e),
    );
    return () => {
      gone = true;
    };
  }, [tx, chain]);
  if (!moved?.length) return null;
  const to = (address: string) => names.find(([, a]) => a === address)?.[0] ?? "another account";
  return (
    <>
      Stellar’s public server, Horizon, shows{" "}
      {moved.map((m) => `${m.amount} ${m.asset} to ${to(m.to)}`).join(" and ")}.{" "}
    </>
  );
}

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
    <>
      <p>
        <Icon mark="running" /> Step {at + 1} of {steps.length}: {titles[steps[at]!.id]}
      </p>
      <Slow steps={steps} />
    </>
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
