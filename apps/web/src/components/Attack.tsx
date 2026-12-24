import { useMemo, useState } from "react";
import { ATTACKS, BAD_SIGNATURE, attack, attackChain, targetOf, type AttackChain, type AttackId, type Outcome, type Target } from "../attack";
import { REPO_URL, explorer } from "../config";
import { periodName, xlm, type Deployment } from "../data";
import { GDP_GROWTH } from "../figures";
import { STAKE } from "../open-market";
import { Ext, Status, utc } from "./ui";

interface Words {
  title: string;
  say: string;
  /** The answer the reason below belongs to. Any other answer is shown without one. */
  code: string;
  why: string;
}

function words(id: AttackId, t: Target, figure: string): Words {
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
        say: `Record ${figure} for ${next}, which has no figure yet.`,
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
      return {
        title: "Bet after the close",
        say: `Put ${xlm(STAKE)} XLM on YES in “${t.market!.question}”`,
        code: "BettingClosed",
        why: `Betting closed on ${utc(t.market!.closesAt)}. The time was fixed when the market opened.`,
      };
  }
}

type State = Outcome | { state: "asking" };

function Answer({ is, w }: { is: State | undefined; w: Words }) {
  if (!is) return <p className="quiet">Not tried yet</p>;
  if (is.state === "asking") return <p className="quiet">Asking the contract…</p>;
  if (is.state === "unread") {
    return (
      <p>
        <Status tone="warn">No answer</Status> <span className="attack-why">{is.error.split("\n")[0]!.slice(0, 160)}</span>
      </p>
    );
  }
  if (is.state === "accepted") {
    return (
      <p>
        <Status tone="bad">Accepted</Status> <span>The contract would take this call.</span>
      </p>
    );
  }
  return (
    <p>
      <Status tone="good">Refused</Status> <code>{is.code}</code>
      {is.code === w.code && <span className="attack-why">{w.why}</span>}
    </p>
  );
}

const START = "5.0";

/** The visitor tries to cheat the deployed contracts. Every answer on the page is the contract's. */
export function Attack({ deployment, chainFor = attackChain }: { deployment?: Deployment; chainFor?: (d: Deployment) => AttackChain }) {
  const target = useMemo(() => deployment && targetOf(deployment), [deployment]);
  const [text, setText] = useState(START);
  const [states, setStates] = useState<Record<string, State>>({});
  if (!deployment || !target) return null;

  const wanted = Number(text);
  const valid = text.trim() !== "" && Math.abs(wanted) < 100;
  const value = BigInt(valid ? Math.round(wanted * 10) : 0);
  const figure = GDP_GROWTH.value(value);
  const ids = ATTACKS.filter((id) => id !== "bet" || target.market);
  const keyOf = (id: AttackId) => `${deployment.file}/${id}/${value}`;
  const seen = ids.map((id) => states[keyOf(id)]);
  const answered = seen.filter((s) => s && s.state !== "asking").length;
  const refused = seen.filter((s) => s?.state === "refused").length;

  function go(which: readonly AttackId[]) {
    const chain = chainFor(deployment!);
    for (const id of which) {
      const key = keyOf(id);
      setStates((old) => ({ ...old, [key]: { state: "asking" } }));
      void attack(chain, target!, id, value).then((o) => setStates((old) => ({ ...old, [key]: o })));
    }
  }

  return (
    <section id="attack" className="band tint" aria-labelledby="attack-h">
      <div className="wrap">
        <div className="say">
          <h2 id="attack-h">Now try to cheat the contract</h2>
          <p>
            Pick a figure you’d rather see on record and try to get it in. Each try runs the code of the contracts on{" "}
            {deployment.network} and shows what they answer. It’s a simulation, so nothing is stored and it costs nothing.
          </p>
        </div>

        <div className="attack-bar">
          <label>
            The figure you want{" "}
            <input type="number" step="0.1" min="-99.9" max="99.9" inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} /> %
          </label>
          <button type="button" className="button" disabled={!valid || seen.some((s) => s?.state === "asking")} onClick={() => go(ids)}>
            Try all {ids.length}
          </button>
          <p role="status">
            {!valid
              ? "Type a number between −99.9 and 99.9."
              : answered < ids.length
                ? ""
                : refused === ids.length
                  ? `All ${ids.length} refused.`
                  : `${refused} of ${ids.length} refused.`}
          </p>
        </div>

        <ul className="attacks">
          {ids.map((id, i) => {
            const w = words(id, target, figure);
            return (
              <li key={id} aria-label={w.title}>
                <div>
                  <h3>{w.title}</h3>
                  <p>{w.say}</p>
                </div>
                <Answer is={seen[i]} w={w} />
                <button type="button" className="button button-line" aria-label={`Try it: ${w.title}`} disabled={!valid || seen[i]?.state === "asking"} onClick={() => go([id])}>
                  Try it
                </button>
              </li>
            );
          })}
        </ul>

        <p className="attack-limit">
          What would work is the author’s own keys: {target.attestors.threshold} of the {target.attestors.count} attestor keys can
          publish a new figure, and the admin’s key can name new attestors. In this version one person holds them all. No key
          changes a figure that is already final, and anyone can check a new one against what Commerce posted. <Ext href={`${REPO_URL}/blob/main/docs/TRUST_MODEL.md`}>Trust model</Ext>{" "}
          <Ext href={explorer(deployment).contract(deployment.contracts!.oracle!.id)}>Oracle contract</Ext>
        </p>
      </div>
    </section>
  );
}
