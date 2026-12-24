import guide from "../../../../fixtures/rules/bls-price-adjustment.json";
import { commerceTx, explorer } from "../config";
import { GDP, LABEL_NAMES, periodName, scaled, xlm, type Deployment } from "../data";
import { BOND_FUND, BONDS, KALSHI_CONTRACTS, POLYMARKET, THROWN_OFF_DAYS } from "../demand";
import { CMP_WORDS, HEADLINE, headline } from "../question";
import { closingSwap, paidNotes } from "./Notes";
import { Ext, Stamp, day } from "./ui";

/** The first estimate is what the FirstPrint rule picks, so the page calls it by that name from the start. */
const NAMES: Record<string, string> = { ...LABEL_NAMES, ADV: "First print" };

/** What else the demo run settled, from the payouts it recorded. It says nothing unless all of it happened. */
function AlsoSettled({ demo }: { demo: Deployment | undefined }) {
  const notes = paidNotes(demo);
  const swap = demo && closingSwap(demo, notes);
  if (notes.length !== 2 || !swap || !demo.hedge?.markets.some((m) => m.resolve)) return null;
  const [first, second] = notes.map((n) => xlm(n.pay.amount));
  return (
    <p className="hero-also">
      Also settled on testnet: <a href="#note">two GDP-linked notes</a> that paid {first} and {second} XLM, <a href="#swap">a swap</a> that
      paid the {xlm(swap.settle.amount)} XLM between them, and <a href="#outside">another author’s market</a>, built for token prices and
      used without a change to its code.
    </p>
  );
}

/**
 * The opening example: one question, and an official figure on each side of its threshold. The figures come from BEA's
 * documents and the outcomes from the demo run.
 */
export function Hero({ deployments }: { deployments: readonly Deployment[] }) {
  const demo = deployments.find((d) => d.kind === "demo");
  const sides = headline(deployments);
  const threshold = `${scaled(HEADLINE.threshold, GDP.scale)}%`;

  return (
    <section className="hero wrap" aria-labelledby="hero-h">
      <h1 id="hero-h">When reality gets revised, which version should your smart contract believe?</h1>
      <div className="hero-say">
        <p>
          The US Commerce Department posts hashes of its GDP reports on Stellar, but a contract can’t read them. First Print
          matches each report to its hash and keeps every version on chain, so a market, a bond or a swap can name the one it
          pays on before any money moves.
        </p>
        <p className="actions">
          <a className="button" href="#try">
            Try it live
          </a>
          <a href="#attack">Try to cheat it</a>
          <a href="#revision">Why it matters</a>
        </p>
      </div>

      {sides.length > 0 && (
        <div className="fork" role="group" aria-label="One question, two official answers">
          <p className="fork-question">
            Was {periodName(HEADLINE.period)} real GDP growth {CMP_WORDS[HEADLINE.cmp]} {threshold}?
          </p>
          <p className="fork-why">
            The US government published both figures, and both are official. The rule a contract named decides who gets paid.
          </p>
          <div className="prints">
            <p className="prints-line" aria-hidden="true">
              <span>{threshold}</span>
            </p>
            {sides.map((s) => (
              <div key={s.label} className={`print ${s.yes ? "print-yes" : "print-no"}`}>
                <p className="print-name">
                  {NAMES[s.label]} {s.doc.extraction.released_at && <span>{day(s.doc.extraction.released_at)}</span>}
                </p>
                <p className="print-value">{s.value}%</p>
                <Stamp is={s.yes ? "yes" : "no"}>{s.yes ? "YES" : "NO"}</Stamp>
                <p className="quiet links">
                  <Ext href={s.doc.posting ? commerceTx(s.doc.posting.tx_hash) : undefined}>Government hash</Ext>
                  {s.settleTx && <Ext href={explorer(demo).tx(s.settleTx)}>Market settled {s.yes ? "YES" : "NO"}</Ext>}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="hero-more">
        <p className="hero-uses">
          <strong>{BONDS}</strong> of US inflation-protected bonds, <strong>{KALSHI_CONTRACTS.both}</strong> Kalshi contracts and{" "}
          <strong>{POLYMARKET.volume}</strong> traded on Polymarket already depend on a choice like this, written as{" "}
          <a href="#rules">a sentence</a>. The US Bureau of Labor Statistics <Ext href={guide.source_url}>tells contract writers</Ext> to make
          it before they sign. A contract on Ethereum had no rule for it, and{" "}
          <a href="#revision">a revision threw it off</a> for {THROWN_OFF_DAYS} days. On Stellar, a fund that tracks those bonds is already{" "}
          <Ext href={BOND_FUND}>a token</Ext>.
        </p>
        <AlsoSettled demo={demo} />
      </div>
    </section>
  );
}
