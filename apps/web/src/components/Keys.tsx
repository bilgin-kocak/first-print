/**
 * The visitor robs a contract with the oracle's own keys, and fails at one that wants GitHub's
 * signature as well. It happens on a copy of the oracle whose keys are published.
 */
import { useRef, useState, type CSSProperties, type ReactNode } from "react";
import { REPO_URL, explorer } from "../config";
import { openOracle, type Deployment, type OpenOracle } from "../data";
import { dayOf, xlm } from "../format";
import { HOTTEST, LOOT, TRIGGER, newHeist, rob, type HeistRun, type HeistStep } from "../heist";
import { heistChain, type HeistChain } from "../heist-chain";
import { RECORDED, REPORTED, celsius } from "../paris";
import { finished } from "../run";
import { Join } from "./Join";
import { RunStatus, RunSteps, follow } from "./RunSteps";
import { Signed } from "./Signed";
import { Button, Ext, Fold, Section, Stamp } from "./ui";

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
    text: "That code gets the file from the agency or a public archive and reads the number in it. Our own copy counts only if it has the hash that the US Commerce Department posted.",
  },
  {
    title: "GitHub’s signature",
    text: "GitHub signs which code ran, for which account, and a hash of what that code found. We don’t have GitHub’s keys.",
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
  why,
  children,
}: {
  name: string;
  say: string;
  is: "full" | "robbed" | "kept";
  why?: string;
  /** Where to look it up. */
  children: ReactNode;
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
        {why && <span>{why}</span>}
      </p>
      <p className="links">{children}</p>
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
  const action = useRef<HTMLParagraphElement>(null);
  const vaults = useRef<HTMLUListElement>(null);
  const { aid, witness } = deployment?.contracts ?? {};
  if (!deployment || !aid || !open) return null;
  const tenths = BigInt(degrees * 10);
  const busy = run !== undefined && !finished(run);
  const ex = explorer(deployment);
  const [path, commit] = witness?.workflow.split("@") ?? [];
  const file = path?.split("/").slice(2).join("/");
  const sameCode = open.witnessCode && open.witnessCode === deployment.wasm?.witness?.sha256;

  function go() {
    setRun(newHeist(tenths));
    follow(action.current, vaults.current);
    void rob(chainFor(deployment!, open!), tenths, setRun);
  }
  const titles: Record<HeistStep, string> = {
    accounts: "Make two owners and a thief",
    open: `Each owner puts ${money} into a contract`,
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
          We hold all three keys of our oracle, and two are enough to sign a number. A contract
          doesn’t have to trust them: it can ask for GitHub’s signature as well. Try both on a copy
          of the oracle whose keys are public. Make up a temperature, sign it, and see which
          contract pays.
        </>
      }
    >
      <div className="heist">
        <div className="heist-ask">
          <div className="heist-claim">
            <label htmlFor="heist-degrees">Say that Paris reached</label>
            <output htmlFor="heist-degrees">{celsius(tenths)}</output>
            <input
              id="heist-degrees"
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
          </div>
          <p>
            No thermometer says so. Two contracts with the same code pay if it was{" "}
            {celsius(TRIGGER)} or more on a past day that your browser picks. They only ask
            different sources.
          </p>
          <p className="heist-go" ref={action}>
            <Button off={busy} onClick={go}>
              {busy ? "Robbing…" : run ? "Rob them again" : "Rob both contracts"}
            </Button>
          </p>
          <RunStatus
            run={run}
            titles={titles}
            result={
              run?.seconds !== undefined && (
                <p>
                  <strong>
                    You emptied the first contract in {run.seconds} seconds, with{" "}
                    {celsius(run.tenths)} for {dayOf(run.day!)}, which nobody measured.
                  </strong>{" "}
                  The second one still has its {money}: GitHub never signed {celsius(run.tenths)},
                  and no key of ours can do it instead.
                </p>
              )
            }
          >
            <p>
              On testnet, with test money and without a wallet. These three keys are public on
              purpose. The live oracle’s are not.
            </p>
          </RunStatus>
        </div>
        <ul className="vaults" aria-label="The two contracts" ref={vaults}>
          <Vault
            name="Believes our keys"
            say="It asks the oracle: did two of our keys sign this number?"
            is={run?.robbed ? "robbed" : "full"}
          >
            <Ext href={ex.contract(open.aid)}>This contract</Ext>
            <Ext href={ex.contract(open.oracle)}>The oracle it asks</Ext>
          </Vault>
          <Vault
            name="Wants GitHub’s signature too"
            say="It asks the witness: did GitHub sign that our code read this number in the official file?"
            is={run?.refused ? "kept" : "full"}
            why={run?.refused && `GitHub never signed ${celsius(run.tenths)}`}
          >
            <Ext href={ex.contract(aid.id)}>This contract</Ext>
            <Ext href={ex.contract(open.witness)}>The witness it asks</Ext>
          </Vault>
        </ul>
        <div className="heist-run">
          <RunSteps
            steps={(run ?? newHeist(tenths)).steps}
            titles={titles}
            notes={{
              rob: run?.refused && (
                <>
                  Both asked for the same number. The oracle said {celsius(run.tenths)}. The witness
                  has nothing that GitHub signed, so the second contract refused with{" "}
                  <code>{run.refused}</code>: it has no confirmed figure to pay on.
                </>
              ),
            }}
            accounts={[
              ["the first owner", run?.owners?.[0]],
              ["the second owner", run?.owners?.[1]],
              ["the thief", run?.thief],
            ]}
            ex={ex}
          />
        </div>
      </div>

      <div className="proof-end">
        <p>
          <strong>
            The second contract wants two of our keys and GitHub’s signature, so our keys alone
            can’t fake its number.
          </strong>{" "}
          It still trusts GitHub, our public code and the websites that the code reads. The live
          oracle has a witness {sameCode && "with the same code "}beside it, and any contract can
          ask that one.
        </p>
        <p>
          <strong>Our keys can still hold its number back, or cancel it.</strong> A market then
          refunds both sides, and a contract like these two pays nothing to the one who waited.
        </p>
        <p className="links">
          <Ext href={witness && ex.contract(witness.id)}>The live oracle’s witness</Ext>
          {commit && <Ext href={`${REPO_URL}/blob/${commit}/${file}`}>What GitHub runs</Ext>}
          <Ext href={`${REPO_URL}/actions/workflows/confirm.yml`}>Its latest runs</Ext>
          <Ext href={`${REPO_URL}/blob/main/docs/TRUST_MODEL.md`}>What you still have to trust</Ext>
        </p>
      </div>
      {witness && (
        <div className="folds">
          {deployment.confirmations?.length ? (
            <Fold
              id="signed"
              title={`What GitHub signed for ${celsius(REPORTED.value)} and ${celsius(RECORDED.value)}`}
              say="What has to be true before the second contract pays, and a check in your browser"
            >
              <ol className="proof">
                {PROOF.map((p) => (
                  <li key={p.title}>
                    <h4>{p.title}</h4>
                    <p>{p.text}</p>
                  </li>
                ))}
              </ol>
              <Signed key={degrees} deployment={deployment} lie={tenths} />
            </Fold>
          ) : null}
          <Fold
            id="your-account"
            title="Don’t trust our account? Use yours."
            say="One file in a repository of your own confirms our numbers, without a key or a wallet"
          >
            <Join deployment={deployment} />
          </Fold>
        </div>
      )}
    </Section>
  );
}
