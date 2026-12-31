import { FERMATA, REPO_URL } from "../config";
import { FIXTURES, type Deployment } from "../data";
import { day, span, xlm } from "../format";
import { Ext, Fold } from "./ui";

/**
 * How many hours after a release Commerce posted the hash of its document, over every posting in
 * the fixtures, and the last one's date.
 */
export function postingLag(): { count: number; shortest: number; longest: number; last: string } {
  const posted = FIXTURES.flatMap(({ posting, extraction }) =>
    posting && extraction.released_at
      ? [
          {
            at: posting.posted_at,
            hours: (Date.parse(posting.posted_at) - Date.parse(extraction.released_at)) / 3_600_000,
          },
        ]
      : [],
  );
  const hours = posted.map((p) => p.hours);
  return {
    count: hours.length,
    shortest: Math.min(...hours),
    longest: Math.max(...hours),
    last: posted
      .map((p) => p.at)
      .sort()
      .at(-1)!,
  };
}

/** What someone should know before a contract of theirs depends on this version. */
export function Limits({ deployment }: { deployment?: Deployment }) {
  const oracle = deployment?.contracts.oracle;
  if (!oracle) return null;
  const { count, shortest, longest, last } = postingLag();
  return (
    <Fold
      id="limits"
      title="Before you rely on it"
      say="Testnet, one operator, and what happens when Commerce is late"
    >
      <dl className="limits">
        <div>
          <dt>Can I use it with real money?</dt>
          <dd>
            Not yet. It runs on testnet, its contracts have had no outside audit, and one developer,{" "}
            <Ext href="https://github.com/bilgin-kocak">bilgin-kocak</Ext>, holds every key.
            Independent attestors and a council for disputes come first. A contract that asks{" "}
            <a href="#keys">the witness</a> no longer depends on those keys for a true number.
          </dd>
        </div>
        <div>
          <dt>Who uses it?</dt>
          <dd>
            No outside project yet. <Ext href={FERMATA.url}>Fermata</Ext>, which reads the live
            oracle on testnet, is by the same author.
          </dd>
        </div>
        <div>
          <dt>What if Commerce posts late, or stops?</dt>
          <dd>
            The oracle waits. Up to {day(last)}, Commerce’s {count} hashes came{" "}
            {shortest.toFixed(1)} to {longest.toFixed(1)} hours after the release. The report of
            December 23, 2026 still had none a week later. Each market sets its own deadline and
            refunds everyone once that passes without a figure. From January 2027 BEA publishes GDP
            only as a web page. An extractor for that page is ready, but we don’t know yet what the
            Commerce Department will hash.
          </dd>
        </div>
        <div>
          <dt>Who can stop a wrong figure?</dt>
          <dd>
            Anyone. A new figure can be challenged for {span(oracle.challenge_window)}, with a bond
            of {xlm(oracle.bond_amount)} XLM. Contracts that pay on it then wait for the admin’s
            ruling, up to their own deadline. With real money the window would be 24 hours.
          </dd>
        </div>
        <div>
          <dt>Can you change the contracts, or a figure?</dt>
          <dd>
            No. None of our contracts has an upgrade function, and the oracle has no call that
            changes or deletes a figure. What the keys can do is{" "}
            <a href="#keys">sign a false new one</a>, or cancel one. You can{" "}
            <Ext href={`${REPO_URL}#check-that-the-live-oracle-runs-this-code`}>
              check that the live oracle runs this repo’s code
            </Ext>
            .
          </dd>
        </div>
      </dl>
    </Fold>
  );
}
