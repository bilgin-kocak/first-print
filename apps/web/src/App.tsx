import { useEffect, useState } from "react";
import { HORIZON_URL, explorer, rpcUrl } from "./config";
import { DEPLOYMENTS, type Deployment } from "./data";
import { Evidence } from "./components/Evidence";
import { Hero } from "./components/Hero";
import { Markets } from "./components/Markets";
import { Notes } from "./components/Notes";
import { Payrolls } from "./components/Payrolls";
import { TamperPanel } from "./components/TamperPanel";
import { Timeline } from "./components/Timeline";
import { TryIt } from "./components/TryIt";
import { Ext, Hash, utc } from "./components/ui";

const KIND_NAMES: Record<Deployment["kind"], string> = {
  live: "Live oracle",
  demo: "Demo run",
  rehearsal: "Rehearsal",
};

function useNow(): bigint {
  const [now, setNow] = useState(() => BigInt(Math.floor(Date.now() / 1000)));
  useEffect(() => {
    const t = setInterval(() => setNow(BigInt(Math.floor(Date.now() / 1000))), 5000);
    return () => clearInterval(t);
  }, []);
  return now;
}

/** The browser looks for #section before React has rendered it, so a link to one would stay at the top. */
function useLinkedSection(): void {
  useEffect(() => document.getElementById(window.location.hash.slice(1))?.scrollIntoView(), []);
}

function DemoSteps({ d }: { d: Deployment }) {
  const ex = explorer(d);
  if (!d.demo_steps?.length) return null;
  return (
    <section id="run" aria-labelledby="run-h">
      <h2 id="run-h">What this demo run did</h2>
      <p className="lede">
        The summary that <code>pnpm demo</code> wrote to <code>deployments/{d.file}</code> on {utc(d.updated_at)}.
      </p>
      <div className="table-scroll">
      <table className="steps">
        <thead>
          <tr>
            <th>§</th>
            <th>Step</th>
            <th>Outcome</th>
            <th>Transaction</th>
          </tr>
        </thead>
        <tbody>
          {d.demo_steps.map((s, i) => (
            <tr key={i}>
              <td>{s.step}</td>
              <td>{s.what}</td>
              <td>{s.outcome}</td>
              <td>{s.tx ? <Ext href={ex.tx(s.tx)}>{<Hash value={s.tx} chars={6} />}</Ext> : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </section>
  );
}

export function App({ deployments = DEPLOYMENTS }: { deployments?: readonly Deployment[] }) {
  const [file, setFile] = useState(deployments[0]?.file);
  const deployment = deployments.find((d) => d.file === file);
  const now = useNow();
  const ex = explorer(deployment);
  useLinkedSection();

  return (
    <>
      <Hero deployments={deployments} showRun={Boolean(deployment?.demo_steps?.length)} />
      <main className="wrap">
        {deployments.length > 0 && (
          <div className="source">
            <span className="muted small">Reading from</span>
            <div className="picker" role="radiogroup" aria-label="Deployment">
              {deployments.map((d) => (
                <button
                  key={d.file}
                  type="button"
                  role="radio"
                  aria-checked={d.file === file}
                  className={d.file === file ? "active" : ""}
                  title={`deployments/${d.file}`}
                  onClick={() => setFile(d.file)}
                >
                  {KIND_NAMES[d.kind]}
                </button>
              ))}
            </div>
          </div>
        )}
        <TryIt deployment={deployment} />
        <Evidence />
        <Notes deployments={deployments} />
        <Timeline deployment={deployment} now={now} />
        <Markets deployment={deployment} />
        <Payrolls deployment={deployment} now={now} />
        <TamperPanel />
        {deployment && <DemoSteps d={deployment} />}
        <section id="config" aria-labelledby="config-h">
          <h2 id="config-h">Configuration</h2>
          <dl className="config">
            <dt>Deployment file</dt>
            <dd>{deployment ? `deployments/${deployment.file} (${deployment.network}, updated ${utc(deployment.updated_at)})` : "none in this build"}</dd>
            {deployment?.contracts?.oracle && (
              <>
                <dt>Oracle</dt>
                <dd>
                  <Ext href={ex.contract(deployment.contracts.oracle.id)}>{deployment.contracts.oracle.id}</Ext>{" "}
                  <span className="muted">challenge window {deployment.contracts.oracle.challenge_window} s</span>
                </dd>
              </>
            )}
            {deployment?.contracts?.market && (
              <>
                <dt>Market contract</dt>
                <dd>
                  <Ext href={ex.contract(deployment.contracts.market.id)}>{deployment.contracts.market.id}</Ext>
                </dd>
              </>
            )}
            {deployment && (
              <>
                <dt>Soroban RPC</dt>
                <dd>{rpcUrl(deployment)}</dd>
              </>
            )}
            <dt>Horizon (mainnet)</dt>
            <dd>{HORIZON_URL}</dd>
          </dl>
          <p className="muted small">
            Every value on this page is a simulated contract read. Only “Open the market” sends transactions, on testnet, from
            test accounts your browser makes for that run. Set <code>VITE_RPC_URL</code> and{" "}
            <code>VITE_HORIZON_URL</code> at build time to use other endpoints.
          </p>
        </section>
      </main>
      <footer className="wrap muted small">
        Values are extracted from BEA's PDFs by open-source code and checked against hashes the Commerce Department
        posted; anyone can rerun <code>pnpm fp verify</code>. Payroll values have no government hash and are
        attested-only. Attestors and dispute resolution are run by the author in this version.
      </footer>
    </>
  );
}
