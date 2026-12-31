import { EXPLORER } from "@first-print/core";
import { FERMATA, REPO_URL } from "../config";
import type { Deployment } from "../data";
import { onMore } from "../links";
import { AID_RULE, askCommand, feedCommand } from "../snippets";
import { Ext, Fold, Terminal } from "./ui";

/**
 * Marks the oracle call, which is the only line a contract needs from First Print, and quiets the
 * comments.
 */
function Rust({ code }: { code: string }) {
  return (
    <pre className="code" tabIndex={0} role="region" aria-label="Rust source">
      <code>
        {code.split("\n").map((line, i) => (
          <span
            key={i}
            className={
              line.includes(".resolve(")
                ? "code-key"
                : line.trim().startsWith("//")
                  ? "code-quiet"
                  : undefined
            }
          >
            {line}
            {"\n"}
          </span>
        ))}
      </code>
    </pre>
  );
}

const ANSWERS = [
  {
    name: "Ready",
    text: "The version your rule names is final. You get its value, its label and its release time.",
  },
  {
    name: "Pending",
    text: "It isn’t out yet, or it is still open to challenge. Wait, and refund after your own deadline.",
  },
  {
    name: "Unavailable",
    text: "The release was cancelled, so this rule can never have an answer.",
  },
];

export function Build({ deployment }: { deployment?: Deployment }) {
  const command = askCommand(deployment);
  const price = feedCommand(deployment);
  const live = deployment?.kind === "live" ? "live " : "";
  return (
    <section id="build" className="band ink" aria-labelledby="build-h">
      <div className="wrap build">
        <div className="build-say">
          <h2 id="build-h">Settle your own contract with one call</h2>
          <p>
            Copy <Ext href={`${REPO_URL}/blob/main/examples/first_print.rs`}>one file</Ext> into
            your Soroban contract and make the highlighted call. The code here is from the contract
            that settled the bet above.
          </p>
          <p>
            Give it <a href="#keys">the witness</a>’s address instead of the oracle’s, and the same
            call takes only numbers that GitHub has signed for.
          </p>
          <p>
            <Ext href={FERMATA.url}>Fermata</Ext>, another project by the same author, uses it:{" "}
            <Ext href={`${FERMATA.url}/tree/main/contracts/figure`}>its contract</Ext> pays for a
            figure that an AI agent bought only if it matches the oracle’s. In a scripted test on
            testnet, 4.3% <Ext href={EXPLORER.testnetTx(FERMATA.paid)}>was paid</Ext> and the
            outdated 3.4% <Ext href={EXPLORER.testnetTx(FERMATA.refunded)}>was refunded</Ext>.
          </p>
          <dl>
            {ANSWERS.map((a) => (
              <div key={a.name}>
                <dt>
                  <code>{a.name}</code>
                </dt>
                <dd>{a.text}</dd>
              </div>
            ))}
          </dl>
          <p className="links">
            <Ext href={`${REPO_URL}#use-it-in-your-contract`}>Add it to your contract</Ext>
            <Ext href={`${REPO_URL}/blob/main/examples/aid/src/lib.rs`}>Full example</Ext>
            <Ext href={`${REPO_URL}/blob/main/examples/ask.mjs`}>Ask from JavaScript</Ext>
            <a href="#limits">Before you rely on it</a>
          </p>
        </div>
        <div className="build-code">
          <Rust code={AID_RULE} />
          {command && (
            <Terminal title={`Ask the ${live}oracle from a terminal`} command={command} />
          )}
          {price && (
            <div className="folds">
              <Fold
                id="prices"
                title="Your contract already reads prices?"
                say="Then it may need no new code: our feed answers SEP-40, as Reflector’s feeds do"
              >
                <p>
                  Each estimate comes as a price with 14 decimals. If your contract lets you set its
                  price source, point it here and ask for the estimate by name. We tested that on{" "}
                  <a href={onMore("#outside")}>another author’s market</a>.
                </p>
                <Terminal title={`Ask the ${live}feed for the second estimate`} command={price} />
              </Fold>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
