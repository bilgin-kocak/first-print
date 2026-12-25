import { REPO_URL } from "../config";
import type { Deployment } from "../data";
import { NOTE_COUPON, askCommand } from "../snippets";
import { Copy, Ext } from "./ui";

/** Marks the oracle call, which is the only line a contract needs from First Print, and quiets the comments. */
function Rust({ code }: { code: string }) {
  return (
    <pre className="code" tabIndex={0} aria-label="Rust source">
      <code>
        {code.split("\n").map((line, i) => (
          <span key={i} className={line.includes(".resolve(") ? "code-key" : line.trim().startsWith("//") ? "code-quiet" : undefined}>
            {line}
            {"\n"}
          </span>
        ))}
      </code>
    </pre>
  );
}

const ANSWERS = [
  { name: "Ready", text: "The version your rule names is final. You get its value, its label and its release time." },
  { name: "Pending", text: "It isn’t out yet, or it is still open to challenge. Wait, and refund after your own deadline." },
  { name: "Unavailable", text: "The release was cancelled, so this rule can never have an answer." },
];

export function Build({ deployment }: { deployment?: Deployment }) {
  const command = askCommand(deployment);
  return (
    <section id="build" className="band ink" aria-labelledby="build-h">
      <div className="wrap build">
        <div className="build-say">
          <h2 id="build-h">Settle your own contract with one call</h2>
          <p>
            Any Soroban contract can read First Print. This is how the GDP-linked note above works out its coupon, and the
            highlighted line is all it needs from us.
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
            <Ext href={`${REPO_URL}/blob/main/examples/note/src/lib.rs`}>Full example</Ext>
            <a href="#limits">Before you rely on it</a>
          </p>
        </div>
        <div className="build-code">
          <Rust code={NOTE_COUPON} />
          {command && (
            <div className="terminal">
              <p>
                <span>Ask the live oracle from a terminal</span>
                <Copy text={command} label="Copy command" />
              </p>
              <pre className="code" tabIndex={0} aria-label="Terminal command">
                <code>{command}</code>
              </pre>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
