import { useMemo, useState, type ReactNode } from "react";
import {
  ATTACKS,
  BAD_SIGNATURE,
  attack,
  attackChain,
  attackForReal,
  targetOf,
  type AttackChain,
  type AttackId,
  type Reply,
  type Target,
} from "../attack";
import { REPO_URL, explorer } from "../config";
import type { Deployment } from "../data";
import { GDP_GROWTH } from "../figures";
import { periodName, utc, xlm } from "../format";
import { onMain } from "../links";
import { STAKE } from "../open-market";
import { Button, Ext, Section, Status, useHandover } from "./ui";

interface Words {
  title: string;
  say: string;
  /** The answer the reason below belongs to. Any other answer is shown without one. */
  code: string;
  why: string;
}

/** Nothing for a bet if there is no market to bet on. */
function words(id: AttackId, t: Target, figure: string): Words | undefined {
  const first = GDP_GROWTH.value(t.value);
  const quarter = periodName(t.period);
  const next = periodName(t.next);
  const { threshold, count } = t.attestors;
  switch (id) {
    case "overwrite":
      return {
        title: "Change the first print",
        say: `Record ${figure} for ${quarter} instead of ${first}.`,
        code: "LabelExists",
        why: `${quarter} already has a first print, and the contract has no call that changes or deletes one.`,
      };
    case "admin":
      return {
        title: "Use the admin’s key",
        say: `Suppose you stole it. Throw out ${first}, so that another figure can become the first print.`,
        code: "NotDisputed",
        why: "The admin can only throw out a figure that someone challenged in time. This one is final.",
      };
    case "invent":
      return {
        title: "Publish a figure yourself",
        say: `Record ${figure} for ${next}, which has no figure on the oracle yet.`,
        code: "ThresholdNotMet",
        why: `That takes signatures from ${threshold} of the ${count} attestors.`,
      };
    case "forge":
      return {
        title: "Sign it with your own keys",
        say: `Your browser makes ${threshold} keys and signs the same claim an attestor would.`,
        code: BAD_SIGNATURE,
        why: "The contract checks every signature against the attestors’ keys, and yours aren’t among them.",
      };
    case "borrow":
      return {
        title: "Borrow real signatures",
        say: `Take the ones the attestors gave for ${first} from that transaction and put them under your figure.`,
        code: BAD_SIGNATURE,
        why: "A signature covers the quarter, the figure and the document. Change one and it no longer fits.",
      };
    case "bet":
      return (
        t.market && {
          title: "Bet after the close",
          say: `Put ${xlm(STAKE)} XLM on YES in “${t.market.question}”`,
          code: "BettingClosed",
          why: `Betting closed on ${utc(t.market.closesAt)}. The time was fixed when the market opened.`,
        }
      );
  }
}

type State = Reply | { state: "asking" };

function Answer({ is }: { is: State | undefined }) {
  if (!is) return <span className="quiet">Not tried yet</span>;
  if (is.state === "asking") return <span className="quiet">Asking the contract…</span>;
  if (is.state === "unread") return <Status tone="warn">No answer</Status>;
  if (is.state === "accepted") return <Status tone="bad">Accepted</Status>;
  return (
    <span>
      <Status tone="good">Refused</Status> <code>{is.code}</code>
    </span>
  );
}

/**
 * What the answer means. A refusal for a reason that this page didn't foresee has only its code.
 */
function why(is: State | undefined, w: Words): string {
  if (is?.state === "refused" && is.code === w.code) return w.why;
  if (is?.state === "accepted") return "The contract would take this call.";
  if (is?.state === "unread") return noResult(is.error);
  return "";
}

const noResult = (error: string) => `No result: ${error}.`;

type Sent = Reply | { state: "sending" };

/**
 * A refused call, sent for real: the visitor's own, or for the admin's key the one that `pnpm demo`
 * sent.
 */
function OnLedger({
  is,
  tx,
  name,
  send,
}: {
  is: Sent | undefined;
  tx: (hash: string) => string | undefined;
  name: string;
  send: () => void;
}) {
  if (is?.state === "sending") return <p className="quiet">Sending it from a new test account…</p>;
  if (is?.state === "refused" && is.tx) {
    return (
      <p>
        On the ledger as <Ext href={tx(is.tx)}>a failed transaction</Ext>
      </p>
    );
  }
  return (
    <p>
      {is?.state === "unread" && noResult(is.error)}{" "}
      {is?.state === "unread" && is.tx && <Ext href={tx(is.tx)}>See if it landed</Ext>}{" "}
      <button
        type="button"
        className="attack-send"
        aria-label={`Send it anyway: ${name}`}
        onClick={send}
      >
        Send it anyway
      </button>
    </p>
  );
}

/** One way to cheat: what it does, the button that tries it and what the contract said. */
function AttackRow({
  w,
  is,
  off,
  onTry,
  children,
}: {
  w: Words;
  is: State | undefined;
  off: boolean;
  onTry: () => void;
  children: ReactNode;
}) {
  const { around, to } = useHandover<HTMLDivElement>();
  return (
    <li aria-label={w.title} {...around}>
      <div>
        <h3>{w.title}</h3>
        <p>{w.say}</p>
      </div>
      <div className="attack-do">
        <Button
          className="button button-line"
          aria-label={`Try it: ${w.title}`}
          off={off}
          onClick={onTry}
        >
          Try it
        </Button>
        <Answer is={is} />
      </div>
      <div className="attack-why" aria-live="polite" {...to}>
        <p>{why(is, w)}</p>
        {is?.state === "refused" && children}
      </div>
    </li>
  );
}

/** One way to cheat with one figure. Its answers are kept under `key`. */
interface Try {
  id: AttackId;
  key: string;
}

const START = "5.0";

/**
 * The visitor tries to cheat the deployed contracts. Every answer on the page is the contract's.
 */
export function Attack({
  deployment,
  demo,
  chainFor = attackChain,
  sendFor = attackForReal,
}: {
  deployment?: Deployment;
  /** The last demo run, whose admin tried it with the real key. */
  demo?: Deployment;
  chainFor?: (d: Deployment) => AttackChain;
  sendFor?: typeof attackForReal;
}) {
  const target = useMemo(() => deployment && targetOf(deployment), [deployment]);
  const [text, setText] = useState(START);
  const [states, setStates] = useState<Record<string, State>>({});
  const [sent, setSent] = useState<Record<string, Sent>>({});
  if (!deployment || !target) return null;

  const tenths = Math.round(Number(text) * 10);
  const valid = text.trim() !== "" && Math.abs(tenths) <= 999;
  const value = BigInt(valid ? tenths : 0);
  const figure = valid ? GDP_GROWTH.value(value) : "your figure";
  const tries = ATTACKS.flatMap((id) => {
    const w = words(id, target, figure);
    const key = `${deployment.file}/${id}/${value}`;
    return w ? [{ id, key, w, is: valid ? states[key] : undefined }] : [];
  });
  const answered = tries.filter((t) => t.is && t.is.state !== "asking").length;
  const refused = tries.filter((t) => t.is?.state === "refused").length;

  const go = (which: readonly Try[]) => {
    const chain = chainFor(deployment);
    for (const { id, key } of which) {
      setStates((old) => ({ ...old, [key]: { state: "asking" } }));
      void attack(chain, target, id, value).then((o) => setStates((old) => ({ ...old, [key]: o })));
    }
  };

  const send = ({ id, key }: Try) => {
    setSent((old) => ({ ...old, [key]: { state: "sending" } }));
    void sendFor(deployment, target, id, value).then((o) =>
      setSent((old) => ({ ...old, [key]: o })),
    );
  };

  const byAdmin = demo?.txs?.find((t) => t.refused === "NotDisputed")?.hash;

  return (
    <Section
      id="attack"
      title="Now try to cheat the contract"
      say={
        <>
          Pick a figure you’d rather see on record and try to get it in. A try simulates the call on
          the live contracts. Send it anyway, no wallet needed, and {deployment.network}’s ledger
          keeps the failed transaction.
        </>
      }
    >
      <p className="attack-limit">
        <strong>What would work today is the author’s own keys.</strong> One person holds all of
        them in this version: {target.attestors.threshold} of the {target.attestors.count} attestor
        keys can publish a false new figure, and the admin’s key can name new attestors. A contract
        that asks the oracle would believe it, and one that asks the witness wouldn’t. No key
        changes a figure that is already final, and anyone can check a new one against what Commerce
        posted. <a href={onMain("#keys")}>Try both with a copy of the keys</a>{" "}
        <Ext href={`${REPO_URL}/blob/main/docs/TRUST_MODEL.md`}>Trust model</Ext>{" "}
        <Ext href={explorer(deployment).contract(deployment.contracts.oracle.id)}>
          Oracle contract
        </Ext>
      </p>

      <div className="attack-bar">
        <label>
          The figure you want{" "}
          <input
            type="number"
            step="0.1"
            min="-99.9"
            max="99.9"
            inputMode="decimal"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />{" "}
          %
        </label>
        <Button
          off={!valid || tries.some((t) => t.is?.state === "asking")}
          onClick={() => go(tries)}
        >
          Try all {tries.length}
        </Button>
        <p role="status">
          {!valid
            ? "Type a number between −99.9 and 99.9."
            : answered < tries.length
              ? ""
              : refused === tries.length
                ? `All ${tries.length} refused.`
                : `${refused} of ${tries.length} refused.`}
        </p>
      </div>

      <ul className="attacks">
        {tries.map((t) => (
          <AttackRow
            key={t.id}
            w={t.w}
            is={t.is}
            off={!valid || t.is?.state === "asking"}
            onTry={() => go([t])}
          >
            {t.id !== "admin" ? (
              <OnLedger
                is={sent[t.key]}
                tx={explorer(deployment).tx}
                name={t.w.title}
                send={() => send(t)}
              />
            ) : (
              byAdmin && (
                <p>
                  Sent by the demo’s own admin:{" "}
                  <Ext href={explorer(demo).tx(byAdmin)}>a failed transaction</Ext>
                </p>
              )
            )}
          </AttackRow>
        ))}
      </ul>
    </Section>
  );
}
