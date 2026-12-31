/**
 * The visitor robs a contract with the oracle's own keys, and fails at one that wants GitHub's
 * signature as well. It happens on a copy of the oracle whose keys are published.
 */
import { useState, type CSSProperties } from "react";
import { REPO_URL, explorer } from "../config";
import { openOracle, type Deployment, type OpenOracle } from "../data";
import { xlm } from "../format";
import { HOTTEST, LOOT, TRIGGER, newHeist, rob, type HeistRun, type HeistStep } from "../heist";
import { heistChain, type HeistChain } from "../heist-chain";
import { celsius } from "../paris";
import { finished } from "../run";
import { Join } from "./Join";
import { RunEnd, RunSteps } from "./RunSteps";
import { Button, Ext, Section, Stamp } from "./ui";

const money = `${xlm(LOOT)}\u00a0XLM`;
/** What the slider starts with, in degrees. */
const START = 60;
const COINS = Number(LOOT / 10_000_000n);

/** What GitHub's signature stands for, in the order in which it happens. */
const PROOF = [
  {
    title: "One version of our code",
    text: "GitHub starts a new machine and runs our public code there, at the one commit that the witness was made with.",
  },
  {
    title: "The official file",
    text: "That code downloads the file from the official source and reads the number in it.",
  },
  {
    title: "GitHub’s signature",
    text: "GitHub signs which code ran, for which account, and what it read. Nobody else has that key.",
  },
  {
    title: "A check on Stellar",
    text: "The witness verifies the signature itself and compares the number with the oracle’s. Only then does it answer.",
  },
];

/** A contract with money in it, a dot for each XLM. */
function Vault({
  name,
  say,
  is,
  code,
}: {
  name: string;
  say: string;
  is: "full" | "robbed" | "kept";
  code?: string;
}) {
  return (
    <li className={`vault is-${is}`}>
      <h3>{name}</h3>
      <p>{say}</p>
      <div className="coins" aria-hidden="true">
        {Array.from({ length: COINS }, (_, i) => (
          <i key={i} style={{ "--i": i } as CSSProperties} />
        ))}
      </div>
      <p className="vault-is">
        {is === "robbed" ? (
          <Stamp is="NO">Empty</Stamp>
        ) : is === "kept" ? (
          <Stamp is="YES">Still {money}</Stamp>
        ) : (
          <Stamp is="VOID">{money} inside</Stamp>
        )}
        {code && <code>{code}</code>}
      </p>
    </li>
  );
}

export function Keys({
  deployment,
  open = openOracle(),
  chainFor = heistChain,
}: {
  deployment?: Deployment;
  open?: OpenOracle;
  /** Tests pass contracts in memory. */
  chainFor?: (d: Deployment, open: OpenOracle) => HeistChain;
}) {
  const [degrees, setDegrees] = useState(START);
  const [run, setRun] = useState<HeistRun>();
  if (!deployment?.contracts.aid || !open) return null;
  const tenths = BigInt(degrees * 10);
  const busy = run !== undefined && !finished(run);
  const { contracts } = deployment;
  const ex = explorer(deployment);
  const [path, commit] = contracts.witness?.workflow.split("@") ?? [];
  const file = path?.split("/").slice(2).join("/");

  function go() {
    setRun(newHeist(tenths));
    void rob(chainFor(deployment!, open!), tenths, setRun);
  }
  const titles: Record<HeistStep, string> = {
    accounts: "Make an owner and a thief",
    open: `The owner puts ${money} into each contract`,
    lie: `Sign ${celsius(tenths)} with ${open.threshold} of the published keys`,
    rob: "Ask both contracts to pay",
  };

  return (
    <Section
      id="keys"
      ink
      title="Don’t trust us? Take our keys."
      say={
        <>
          Three keys sign every number on our oracle, any two are enough, and one person holds them
          all. So here is a copy of the oracle whose keys everybody has. Make up a temperature, sign
          it, and rob a contract that believes it.
        </>
      }
    >
      <div className="heist">
        <div className="heist-ask">
          <label className="heist-claim">
            <span>Say that Paris reached</span>
            <output>{celsius(tenths)}</output>
            <input
              type="range"
              min={Number(TRIGGER) / 10}
              max={Number(HOTTEST) / 10}
              value={degrees}
              aria-disabled={busy || undefined}
              aria-valuetext={celsius(tenths)}
              onChange={(e) => {
                if (busy) return;
                // A result belongs to the number it was for.
                setRun(undefined);
                setDegrees(Number(e.target.value));
              }}
            />
          </label>
          <p>
            No thermometer says so. Both contracts pay if it was {celsius(TRIGGER)} or more on a
            past day that your browser picks.
          </p>
          <p>
            <Button off={busy} onClick={go}>
              {busy ? "Robbing…" : run ? "Rob them again" : "Rob both contracts"}
            </Button>
          </p>
          <p className="heist-note">
            On testnet, with test money and without a wallet. The keys of this copy are public on
            purpose. The live oracle’s are not.
          </p>
        </div>
        <ul className="vaults" aria-label="The two contracts">
          <Vault
            name="Believes our keys"
            say="It asks the oracle, which takes any number that two of the keys have signed."
            is={run?.robbed ? "robbed" : "full"}
          />
          <Vault
            name="Wants GitHub’s signature too"
            say="It asks the witness, a contract that passes a number on only if GitHub signed that our code read it in the official file."
            is={run?.refused ? "kept" : "full"}
            code={run?.refused}
          />
        </ul>
        <div className="heist-run">
          <RunSteps
            steps={(run ?? newHeist(tenths)).steps}
            titles={titles}
            accounts={[
              ["the owner", run?.owner],
              ["the thief", run?.thief],
            ]}
            ex={ex}
          />
          <RunEnd run={run}>
            {run?.seconds !== undefined && (
              <p>
                <strong>
                  You emptied the first contract with a number that nobody measured. It took{" "}
                  {run.seconds} seconds.
                </strong>{" "}
                The second one still has its {money}: GitHub never signed {celsius(run.tenths)}, and
                no key of ours can do it instead.
              </p>
            )}
          </RunEnd>
        </div>
      </div>

      <h3 className="proof-h">What the witness wants to see</h3>
      <ol className="proof">
        {PROOF.map((p) => (
          <li key={p.title}>
            <h4>{p.title}</h4>
            <p>{p.text}</p>
          </li>
        ))}
      </ol>
      <div className="proof-end">
        <p>
          <strong>Our keys can still hold a number back or cancel it.</strong> Then the money goes
          back to where it came from. They can’t bend a number.
        </p>
        <p>
          <strong>You trust GitHub and the public code instead of us.</strong> The live oracle has
          the same witness beside it, and any contract can ask that one.
        </p>
        <p className="links">
          <Ext href={contracts.witness && ex.contract(contracts.witness.id)}>
            The witness contract
          </Ext>
          {commit && <Ext href={`${REPO_URL}/blob/${commit}/${file}`}>What GitHub runs</Ext>}
          <Ext href={`${REPO_URL}/actions/workflows/confirm.yml`}>Its latest runs</Ext>
          <Ext href={`${REPO_URL}/blob/main/docs/TRUST_MODEL.md`}>What you still have to trust</Ext>
        </p>
      </div>
      <Join deployment={deployment} />
    </Section>
  );
}
