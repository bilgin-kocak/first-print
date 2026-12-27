import { commerceTx, explorer } from "../config";
import { GDP, type Deployment } from "../data";
import { BONDS, POLYMARKET } from "../demand";
import { day, labelName, periodName, scaled, xlm } from "../format";
import { closingSwap, paidNotes } from "../notes";
import { CMP_WORDS, HEADLINE, headline } from "../question";
import { jobs } from "../revised-answers";
import { Ext, Stamp } from "./ui";
import { Watch } from "./Watch";

/**
 * The first estimate is what the FirstPrint rule picks, so the page calls it by that name from the
 * start.
 */
const nameOf = (label: string) => (label === "ADV" ? "First print" : labelName(label));

/**
 * What else the demo run settled, from the payouts it recorded. It says nothing unless all of it
 * happened.
 */
function AlsoSettled({ demo }: { demo: Deployment | undefined }) {
  const notes = paidNotes(demo);
  const swap = demo && closingSwap(demo, notes);
  if (notes.length !== 2 || !swap || !demo.hedge?.markets.some((m) => m.resolve)) return null;
  const [first, second] = notes.map((n) => xlm(n.pay.amount));
  return (
    <p>
      <strong>Also settled on testnet:</strong> <a href="#note">two GDP-linked notes</a> that paid{" "}
      {first} and {second} XLM, <a href="#swap">a swap</a> that paid the {xlm(swap.settle.amount)}{" "}
      XLM between them, and <a href="#outside">our own copy of another author’s market</a>, with its
      code unchanged.
    </p>
  );
}

/**
 * The opening example: one question, and an official figure on each side of its threshold. The
 * figures come from BEA's documents and the outcomes from the demo run.
 */
export function Hero({
  deployments,
  betting,
  covering,
}: {
  deployments: readonly Deployment[];
  betting?: "open" | "closed";
  /** Cover is on sale on a figure that is still to be revised. */
  covering?: boolean;
}) {
  const demo = deployments.find((d) => d.kind === "demo");
  const sides = headline(deployments);
  const threshold = `${scaled(HEADLINE.threshold, GDP.scale)}%`;

  return (
    <section className="hero wrap" aria-labelledby="hero-h">
      <h1 id="hero-h">
        When reality gets revised, which version should your smart contract believe?
      </h1>
      <div className="hero-say">
        <p>
          The US Commerce Department posts hashes of its GDP reports on Stellar, but a contract
          can’t read them. First Print matches each GDP report to its hash and keeps every version
          on chain, so a market, a bond or an insurance policy can name the one it pays on before
          any money moves.
        </p>
        <p className="actions">
          <span className="actions-main">
            <a className="button" href="#try">
              Try it live
            </a>
            <Watch />
          </span>
          {covering ? (
            <a href="#cover-next">Buy cover on the next revision</a>
          ) : (
            betting === "open" && <a href="#next">Bet on the next number</a>
          )}
          <a href="#attack">Try to cheat it</a>
          <span className="actions-note">Runs on Stellar testnet. You don’t need a wallet.</span>
        </p>
      </div>

      {sides.length > 0 && (
        <div className="fork" role="group" aria-label="One question, two official answers">
          <p className="fork-question">
            Was {periodName(HEADLINE.period)} real GDP growth {CMP_WORDS[HEADLINE.cmp]} {threshold}?
          </p>
          <p className="fork-why">
            The US government published both figures, and both are official. The rule a contract
            named decides who gets paid.
          </p>
          <div className="prints">
            <p className="prints-line" aria-hidden="true">
              <span>{threshold}</span>
            </p>
            {sides.map((s) => (
              <div key={s.label} className={`print print-${s.outcome.toLowerCase()}`}>
                <p className="print-name">
                  {nameOf(s.label)}{" "}
                  {s.doc.extraction.released_at && <span>{day(s.doc.extraction.released_at)}</span>}
                </p>
                <p className="print-value">{s.value}%</p>
                <Stamp is={s.outcome} />
                <p className="quiet links">
                  <Ext href={s.doc.posting ? commerceTx(s.doc.posting.tx_hash) : undefined}>
                    Government hash
                  </Ext>
                  {s.settleTx && (
                    <Ext href={explorer(demo).tx(s.settleTx)}>Test market settled {s.outcome}</Ext>
                  )}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}
      <ul className="stakes">
        <li>
          <strong>
            {jobs.changed.reports} of {jobs.followed.reports}
          </strong>{" "}
          US jobs reports were followed by a figure that changes an answer Kalshi had already paid.{" "}
          <a href="#often">See how close it was and buy cover</a>.
        </li>
        <li>
          <strong>{POLYMARKET.volume}</strong> was traded on Polymarket events of the past year
          whose rules <a href="#rules">say if a later correction counts</a>. They pay out on chain.
        </li>
        <li>
          <strong>{BONDS}</strong> of US inflation-protected bonds say which version they pay on, in{" "}
          <a href="#rules">a sentence</a> of their terms.
        </li>
      </ul>
      <div className="hero-also">
        <p>
          <strong>Why not a price feed?</strong> It gives the latest value and doesn’t say which
          estimate that is. <a href="#feed">Every answer of Chainlink’s US GDP feed</a>
        </p>
        <AlsoSettled demo={demo} />
        <p>
          <strong>Check it yourself,</strong> <a href="#timeline">in your browser</a> or with one
          command: <code>pnpm fp verify 2026-11-25</code> compares BEA’s report with the
          government’s hash and our live oracle.
        </p>
      </div>
    </section>
  );
}
