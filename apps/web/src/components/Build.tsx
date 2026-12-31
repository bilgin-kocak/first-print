import { EXPLORER, scaled, type Tier } from "@first-print/core";
import { FERMATA, REPO_URL, explorer } from "../config";
import { GDP, HOUSTON, NEW_YORK, PARIS, PAYEMS, PRICES, STORMS, type Deployment } from "../data";
import { labelName, periodName, span } from "../format";
import { onMore } from "../links";
import { EXAMPLE, knownValues } from "../question";
import { AID_RULE, askCommand, feedCommand } from "../snippets";
import { Copy, Ext, Fold, Terminal } from "./ui";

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

/** The three ways to say which version of a number counts. */
const POLICIES = [
  { name: "FirstPrint", text: "The first number that was published." },
  {
    name: "Label(SECOND)",
    text: "The one with this name, such as the second estimate or the final report.",
  },
  { name: "AsOf(time)", text: "The latest one that was out by then." },
];

const list = new Intl.ListFormat("en-US");

/**
 * What the oracle has numbers of, with a government hash behind them or without: "US jobs and the
 * daily high in New York".
 */
function numbersOf({ vintages }: Deployment, tier: Tier): string {
  const has = (series: { id: string }) =>
    vintages.some((v) => v.series === series.id && v.tier === tier);
  const named = (names: ReadonlyArray<[{ id: string }, string]>) =>
    names.flatMap(([series, name]) => (has(series) ? [name] : []));
  const cities = named([
    [NEW_YORK, "New York"],
    [PARIS, "Paris"],
    [HOUSTON, "Houston"],
  ]);
  return list.format([
    ...named([
      [GDP, "US growth"],
      [PRICES, "US inflation"],
      [PAYEMS, "US jobs"],
      [STORMS, "hurricanes at landfall"],
    ]),
    ...(cities.length > 0 ? [`the daily high in ${list.format(cities)}`] : []),
  ]);
}

/** What the command on the page answers, as the Stellar CLI prints it, and what it means. */
function Answer({ deployment }: { deployment: Deployment }) {
  const [first] = knownValues(deployment, GDP, EXAMPLE);
  if (!first) return null;
  const { value, label, releasedAt } = first;
  return (
    <p className="terminal-answer">
      It answers <code>{JSON.stringify({ Ready: [String(value), label, releasedAt] })}</code>:{" "}
      {scaled(String(value), GDP.scale)}%, written without the point, the{" "}
      {labelName(label).toLowerCase()}, and when it came out, in Unix seconds.{" "}
      <code>{EXAMPLE}</code> is {periodName(EXAMPLE)}.
    </p>
  );
}

export function Build({ deployment }: { deployment?: Deployment }) {
  const command = askCommand(deployment);
  const price = feedCommand(deployment);
  const live = deployment?.kind === "live" ? "live " : "";
  const ex = explorer(deployment);
  const oracle = deployment?.contracts.oracle;
  const witness = deployment?.contracts.witness?.id;
  const hashed = deployment && numbersOf(deployment, "GovAnchored");
  const others = deployment && numbersOf(deployment, "AttestedOnly");
  return (
    <section id="build" className="band ink" aria-labelledby="build-h">
      <div className="wrap build">
        <div className="build-say">
          <h2 id="build-h">Settle your own contract with one call</h2>
          <p>
            Copy <Ext href={`${REPO_URL}/blob/main/examples/first_print.rs`}>one file</Ext> into
            your Soroban contract and make one call: <code>resolve(series, period, policy)</code>.
            The policy says which version of the number counts:
          </p>
          <dl>
            {POLICIES.map((p) => (
              <div key={p.name}>
                <dt>
                  <code>{p.name}</code>
                </dt>
                <dd>{p.text}</dd>
              </div>
            ))}
          </dl>
          <p>
            The answer is <code>Ready</code> with the number, <code>Pending</code> while that
            version isn’t out or can still be challenged
            {oracle && `, for ${span(oracle.challenge_window)} after it was recorded`}, or{" "}
            <code>Unavailable</code> if it was cancelled. A number can come late or never, so give
            your contract a deadline.
          </p>
          {oracle && (
            <div>
              <p>
                <Ext href={ex.contract(oracle.id)}>The {live}oracle</Ext>
                {hashed && ` has ${hashed}, checked against the government’s hashes.`}
                {others &&
                  `${hashed ? " It also" : ""} has ${others}. Those are attested-only: no agency posts a hash of them.`}
              </p>
              <p className="links">
                <Ext
                  href={`${REPO_URL}/blob/main/docs/DEPLOYMENTS.md#what-the-live-oracle-can-be-asked`}
                >
                  Every period and version
                </Ext>
                <Copy text={oracle.id} label="Copy its address" of={`The ${live}oracle`} />
              </p>
            </div>
          )}
          {witness && (
            <p>
              <Ext href={ex.contract(witness)}>The {live}witness</Ext> takes the same call, and has
              only numbers that GitHub has signed for.{" "}
              <Copy text={witness} label="Copy its address" of={`The ${live}witness`} />
            </p>
          )}
          <p className="links">
            <Ext href={`${REPO_URL}#use-it-in-your-contract`}>Add it to your contract</Ext>
            <Ext href={`${REPO_URL}/blob/main/examples/ask.mjs`}>Ask from JavaScript</Ext>
          </p>
        </div>
        <div className="build-code">
          <Rust code={AID_RULE} />
          <p>
            This is from{" "}
            <Ext href={`${REPO_URL}/blob/main/examples/aid/src/lib.rs`}>the contract</Ext> that
            settled the bet at the top of the page. The call is the highlighted line.
          </p>
          {command && (
            <div>
              <Terminal title={`Ask the ${live}oracle from a terminal`} command={command} />
              <Answer deployment={deployment!} />
            </div>
          )}
          <p>
            <strong>
              Used by <Ext href={FERMATA.url}>Fermata</Ext>,
            </strong>{" "}
            another project by the same author.{" "}
            <Ext href={`${FERMATA.url}/tree/main/contracts/figure`}>Its contract</Ext> pays for a
            figure that an AI agent bought only if it matches the oracle’s. In a scripted test on
            testnet, 4.3% <Ext href={EXPLORER.testnetTx(FERMATA.paid)}>was paid</Ext> and the
            outdated 3.4% <Ext href={EXPLORER.testnetTx(FERMATA.refunded)}>was refunded</Ext>.
          </p>
          <p>
            It isn’t ready for real money: it runs on testnet, one developer holds its keys, nobody
            outside has audited it, and no outside project uses it yet.{" "}
            <a href="#limits">Before you rely on it</a>
          </p>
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
