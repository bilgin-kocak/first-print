/** Anybody's GitHub account can confirm our numbers beside ours: the way in, and who has done it. */
import { useEffect, useRef, useState, type FormEvent } from "react";
import { confirmingAccounts } from "@first-print/chain/confirmations";
import { confirmFile } from "@first-print/core";
import { useAction } from "../action";
import { REPO_URL, explorer } from "../config";
import type { Deployment } from "../data";
import { day, oneLine } from "../format";
import { joinNetwork, newFileUrl, repositoryIn, type JoinNetwork } from "../join";
import { Button, Ext } from "./ui";

/** How long somebody has stopped typing before GitHub is asked about the repository. */
const PAUSE_MS = 400;

export function Join({
  deployment,
  network = joinNetwork,
}: {
  deployment: Deployment;
  network?: JoinNetwork;
}) {
  const [text, setText] = useState("");
  /** What GitHub said about a repository, or that it didn't say anything. */
  const [asked, setAsked] = useState<{ repository: string; branch?: string }>();
  /** The branch that GitHub was opened on, or that there was no repository to open. */
  const [sent, setSent] = useState<{ branch: string } | "unnamed">();
  const [copied, setCopied] = useState(false);
  const [all, setAll] = useState(deployment.confirmations ?? []);
  const [looked, setLooked] = useState(false);
  const { busy, failed, run } = useAction();
  const input = useRef<HTMLInputElement>(null);
  const repository = repositoryIn(text);

  useEffect(() => {
    if (!repository) return;
    let wanted = true;
    const answer = (branch?: string) => wanted && setAsked({ repository, branch });
    const timer = setTimeout(
      () => void network.branch(repository).then(answer, () => answer("main")),
      PAUSE_MS,
    );
    return () => {
      wanted = false;
      clearTimeout(timer);
    };
  }, [repository, network]);

  const { witness } = deployment.contracts;
  if (!witness) return null;
  const ex = explorer(deployment);
  const [ours] = witness.workflow.split("/");
  const known = confirmingAccounts(all);
  const about = asked?.repository === repository ? asked : undefined;

  function open(e: FormEvent) {
    e.preventDefault();
    const branch = about?.branch ?? "main";
    setSent(repository ? { branch } : "unnamed");
    if (!repository) return input.current?.focus();
    // A page can only write to the clipboard while it is in front.
    navigator.clipboard?.writeText(confirmFile(witness!)).then(
      () => setCopied(true),
      () => {},
    );
    window.open(newFileUrl(repository, branch, witness!), "_blank", "noopener,noreferrer");
  }

  function note(): string | undefined {
    if (!repository) return sent === "unnamed" ? "Write it as account/repository." : undefined;
    if (about && !about.branch) return "GitHub shows no public repository of that name.";
    if (repository.split("/")[0]!.toLowerCase() === ours!.toLowerCase())
      return "That is our own account. The witness has seen its runs already.";
    if (typeof sent !== "object") return undefined;
    // Somebody who presses at once gets there before GitHub's answer.
    if (about && about.branch !== sent.branch)
      return `Its default branch is ${about.branch}, not ${sent.branch}. Press the button once more.`;
    return `Commit the file there. The run takes about two minutes, and then you find your account in the list.${copied ? " If GitHub opens it empty, paste: the file is on your clipboard." : ""}`;
  }

  return (
    <div className="join" id="your-account">
      <div className="join-in">
        <h3>Don’t trust our account? Use yours.</h3>
        <p>
          Name a public repository of your own. GitHub opens with a nine-line file filled in. Once
          you commit it, GitHub reads our numbers again, signs the result for your account, and
          looks for new ones every day. It takes no key, no wallet and no copy of our code.
        </p>
        <form onSubmit={open}>
          <label htmlFor="join-repository">Your repository on GitHub</label>
          <div className="join-row">
            <input
              id="join-repository"
              ref={input}
              type="text"
              value={text}
              placeholder="account/repository"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              onChange={(e) => {
                setText(e.target.value);
                setSent(undefined);
              }}
            />
            <button type="submit" className="button">
              Open GitHub with the file
            </button>
          </div>
        </form>
        <p className="join-note" role="status">
          {note()}
        </p>
        <details>
          <summary>See the file</summary>
          <pre className="code" tabIndex={0} role="region" aria-label="The workflow file">
            <code>{confirmFile(witness)}</code>
          </pre>
          <p>
            It names our code at one commit, so what it runs can’t change later.{" "}
            <Ext
              href={`${REPO_URL}/blob/main/docs/EXAMPLES.md#confirm-the-numbers-from-your-own-github-account`}
            >
              What it does, and what it can’t
            </Ext>
          </p>
        </details>
      </div>
      <div className="join-who">
        <h4>Who has confirmed the live oracle’s numbers</h4>
        <ul>
          {known.map(({ name, figures, last }) => (
            <li key={name}>
              <p>
                <strong>{name}</strong>
                {name === ours && ", our own account"}
              </p>
              <p>
                {figures} {figures === 1 ? "number" : "numbers"}, the last on{" "}
                {oneLine(day(last.at))}
              </p>
              <p className="links">
                <Ext href={`https://github.com/${last.repository}/actions/runs/${last.run}`}>
                  Its run on GitHub
                </Ext>
                <Ext href={ex.tx(last.tx)}>On the ledger</Ext>
              </p>
            </li>
          ))}
          {!known.some(({ name }) => name !== ours) && <li>Nobody else yet.</li>}
        </ul>
        <p>
          <Button
            className="button button-small"
            off={busy}
            onClick={() =>
              void run(async () => {
                const news = await network.news(deployment);
                setAll([...(deployment.confirmations ?? []), ...news]);
                setLooked(true);
              }, "The network didn’t answer. Try again.")
            }
          >
            {busy ? "Asking the witness…" : "Look for new ones"}
          </Button>
        </p>
        <p role="status">
          {failed ?? (looked && !busy && "This is everybody the witness has seen up to now.")}
        </p>
      </div>
    </div>
  );
}
