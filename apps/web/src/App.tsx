import { useEffect, useState } from "react";
import { COMMERCE_ACCOUNT } from "@first-print/core";
import { HORIZON_URL, commerceAccount, explorer, rpcUrl } from "./config";
import { DEPLOYMENTS, type Deployment } from "./data";
import { Markets } from "./components/Markets";
import { Payrolls } from "./components/Payrolls";
import { TamperPanel } from "./components/TamperPanel";
import { Timeline } from "./components/Timeline";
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

  return (
    <>
      <header className="top">
        <div className="wrap">
          <p className="eyebrow brand">
            <img src={`${import.meta.env.BASE_URL}logo.svg`} alt="" width={40} height={40} />
            First Print
          </p>
          <h1>When reality gets revised, which version should your smart contract believe?</h1>
          <p className="lede">
            The US Commerce Department posts the SHA-256 of each GDP release on Stellar mainnet (account{" "}
            <Ext href={commerceAccount(COMMERCE_ACCOUNT)}>
              <Hash value={COMMERCE_ACCOUNT} chars={6} />
            </Ext>
            ). First Print checks each PDF against that hash, keeps every revision on a Soroban oracle, and lets each market
            choose up front which version settles it.
          </p>
          <nav aria-label="Sections">
            <a href="#timeline">Timeline</a>
            <a href="#markets">Markets</a>
            <a href="#payrolls">Payrolls (attested-only)</a>
            <a href="#tamper">Tamper panel</a>
            {deployment?.demo_steps?.length ? <a href="#run">Demo run</a> : null}
            <a href="#config">Configuration</a>
          </nav>
          {deployments.length > 0 && (
            <div className="picker" role="radiogroup" aria-label="Deployment">
              {deployments.map((d) => (
                <button
                  key={d.file}
                  type="button"
                  role="radio"
                  aria-checked={d.file === file}
                  className={d.file === file ? "active" : ""}
                  onClick={() => setFile(d.file)}
                >
                  {KIND_NAMES[d.kind]} <span className="muted">{d.file}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </header>
      <main className="wrap">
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
            Read-only: this page simulates contract reads and never signs anything. Set <code>VITE_RPC_URL</code> and{" "}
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
