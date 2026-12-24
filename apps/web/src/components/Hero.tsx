import { COMMERCE_ACCOUNT } from "@first-print/core";
import { REPO_URL, commerceAccount, commerceTx, explorer } from "../config";
import { GDP, LABEL_NAMES, periodName, scaled, type Deployment } from "../data";
import { CMP_WORDS, HEADLINE, headline } from "../question";
import { Ext } from "./ui";

/** The opening example: one question, two official answers. Values come from BEA's documents, outcomes from the demo run. */
export function Hero({ deployments, showRun }: { deployments: readonly Deployment[]; showRun: boolean }) {
  const demo = deployments.find((d) => d.kind === "demo");
  const sides = headline(deployments);
  return (
    <header className="top">
      <div className="wrap">
        <div className="topbar">
          <p className="brand">
            <img src={`${import.meta.env.BASE_URL}logo.svg`} alt="" width={36} height={36} />
            First Print
          </p>
          <nav aria-label="Sections">
            <a href="#try">Try it</a>
            <a href="#open">Open a market</a>
            <a href="#note">GDP note</a>
            <a href="#timeline">Timeline</a>
            <a href="#markets">Markets</a>
            <a href="#tamper">Tamper panel</a>
            <a href="#payrolls">Payrolls</a>
            {showRun ? <a href="#run">Demo run</a> : null}
            <a href={REPO_URL}>GitHub</a>
          </nav>
        </div>
        <div className="hero">
          <div>
            <h1>When reality gets revised, which version should your smart contract believe?</h1>
            <p className="hero-lede">
              The US government publishes each quarter's GDP more than once, and the number changes. First Print keeps every
              version on Stellar, checks it against the hash the{" "}
              <Ext href={commerceAccount(COMMERCE_ACCOUNT)}>Commerce Department posts on mainnet</Ext>, and lets a contract
              choose which one counts before any money moves.
            </p>
            <p className="cta">
              <a className="button primary" href="#try">
                Try it live
              </a>
              <a className="button" href="#timeline">
                Verify a document
              </a>
            </p>
          </div>
          {sides.length === 2 && (
            <div className="fork" role="group" aria-label="One question, two official answers">
              <p className="fork-question">
                Was {periodName(HEADLINE.period)} real GDP growth {CMP_WORDS[HEADLINE.cmp]}{" "}
                {scaled(HEADLINE.threshold, GDP.scale)}%?
              </p>
              <div className="fork-sides">
                {sides.map((s) => (
                  <div key={s.label} className={`side ${s.yes ? "side-yes" : "side-no"}`}>
                    <span className="side-name">{LABEL_NAMES[s.label]}</span>
                    <span className="side-value">{s.value}%</span>
                    <span className="side-verdict">{s.yes ? "YES" : "NO"}</span>
                    <span className="side-links small">
                      <Ext href={s.doc.posting ? commerceTx(s.doc.posting.tx_hash) : undefined}>Government hash</Ext>
                      {s.settleTx && <Ext href={explorer(demo).tx(s.settleTx)}>Market settled {s.yes ? "YES" : "NO"}</Ext>}
                    </span>
                  </div>
                ))}
              </div>
              <p className="fork-note small">Same agency, same quarter, both authentic. The rule decides who gets paid.</p>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
