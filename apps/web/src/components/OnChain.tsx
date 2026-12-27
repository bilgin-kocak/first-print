import { HORIZON_URL, REPO_URL, explorer, rpcUrl } from "../config";
import type { Deployment } from "../data";
import { span, utc } from "../format";
import { Ext, Fact, Fold } from "./ui";

const KIND_NAMES: Record<Deployment["kind"], string> = {
  live: "Live deployment",
  demo: "Demo run",
  rehearsal: "Rehearsal",
};
const KIND_NOTES: Record<Deployment["kind"], string> = {
  live: "The oracle that answers the questions on this page, and its market.",
  demo: "One run of pnpm demo, which plays the whole story and tries to cheat it.",
  rehearsal: "A practice run.",
};

const CONTRACTS = [
  ["oracle", "Oracle"],
  ["market", "Market"],
  ["feed", "Price feed"],
  ["swap", "Swap"],
  ["cover", "Revision cover"],
] as const;

function DemoRun({ d }: { d: Deployment }) {
  const ex = explorer(d);
  if (!d.demo_steps?.length) return null;
  const refused = new Set(d.txs?.filter((t) => t.refused).map((t) => t.hash));
  return (
    <details id="run" className="demo-run">
      <summary>What the demo run did, in {d.demo_steps.length} steps</summary>
      <div className="table-scroll" tabIndex={0} role="region" aria-label="Demo run steps">
        <table>
          <thead>
            <tr>
              <th>Step</th>
              <th>Outcome</th>
              <th>Proof</th>
            </tr>
          </thead>
          <tbody>
            {d.demo_steps.map((s, i) => (
              <tr key={i}>
                <td>{s.what}</td>
                <td>{s.outcome}</td>
                <td>
                  {s.tx ? (
                    <Ext href={ex.tx(s.tx)}>
                      {refused.has(s.tx) ? "Failed transaction" : "Transaction"}
                    </Ext>
                  ) : (
                    "No transaction"
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

/** The contracts behind the page, for anyone who would rather read the chain than the page. */
export function OnChain({ deployments }: { deployments: readonly Deployment[] }) {
  const demo = deployments.find((d) => d.demo_steps?.length);
  return (
    <Fold
      id="config"
      title="The contracts, and how to check their code"
      say="IDs, signed builds and every step of the demo run"
    >
      <p className="fold-say">
        The answers, statuses, notes and markets above are read from these contracts while you look,
        and “Verify in your browser” fetches the government’s memo from Horizon. The page sends a
        transaction only when you bet, settle, collect, open a market or press “Send it anyway”: on
        testnet, from accounts your browser makes.
      </p>
      {deployments.length === 0 && <p>This build has no deployment file.</p>}
      <div className="contracts">
        {deployments.map((d) => {
          const ex = explorer(d);
          return (
            <div key={d.file}>
              <h3>{KIND_NAMES[d.kind]}</h3>
              <p>{KIND_NOTES[d.kind]}</p>
              <dl className="facts">
                {CONTRACTS.map(([contract, name]) => {
                  const id = d.contracts[contract]?.id;
                  return (
                    <Fact key={contract} name={name}>
                      {id && (
                        <Ext href={ex.contract(id)}>
                          <code>{id}</code>
                        </Ext>
                      )}
                    </Fact>
                  );
                })}
                <Fact name="Challenges">
                  open for {span(d.contracts.oracle.challenge_window)} after each value
                </Fact>
                <Fact name="Read from">{rpcUrl(d)}</Fact>
                <Fact name="Updated">
                  {utc(d.updated_at)},{" "}
                  <Ext href={`${REPO_URL}/blob/main/deployments/${d.file}`}>{d.file}</Ext>
                </Fact>
              </dl>
            </div>
          );
        })}
      </div>
      <h3>Is it the code on GitHub?</h3>
      <p className="code-check">
        Yes, and{" "}
        <Ext href={`${REPO_URL}#check-that-the-live-oracle-runs-this-code`}>
          two commands check it
        </Ext>
        . GitHub built the live contracts from the public source and signed the hash of each one.
        Every change to the code runs more than 1,500 tests, three minutes of fuzzing and the whole
        demo on a local network (
        <Ext href={`${REPO_URL}/actions/workflows/ci.yml`}>latest runs</Ext>). A tool also put 439
        mistakes into the contracts, one at a time, and{" "}
        <Ext href={`${REPO_URL}/actions/workflows/mutants.yml`}>the tests noticed each of them</Ext>
        .
      </p>
      <p className="quiet">Commerce’s postings are read from {HORIZON_URL}, on Stellar mainnet.</p>
      {demo && <DemoRun d={demo} />}
    </Fold>
  );
}
