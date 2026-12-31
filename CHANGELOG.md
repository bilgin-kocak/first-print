# Changelog

What changed for someone who uses the contracts, the commands or the site. There are no numbered releases yet: a contract on testnet is known by the hash of its code, which GitHub has signed ([how to check](README.md#check-that-the-live-oracle-runs-this-code)).

The code of the oracle and of the market is the same since the live ones were deployed on December 21, 2026, and that of the price feed since December 24.

## December 31, 2026

- **A contract that doesn't take our word:** [`contracts/witness`](contracts/witness/src/lib.rs) answers only with a number that a run on GitHub has read again in the official document, and checks GitHub's signature on the ledger. The runs start four times a day. Any other GitHub account can confirm the numbers too: name a repository on [the site](https://bilgin-kocak.github.io/first-print/#your-account), and GitHub opens with [the nine-line file](docs/EXAMPLES.md#confirm-the-numbers-from-your-own-github-account) filled in. The site lists the accounts that have, and your browser can check [what GitHub signed](https://bilgin-kocak.github.io/first-print/#signed).
- **JavaScript:** [`examples/ask.mjs`](examples/ask.mjs) asks for a number with nothing but Stellar's SDK.
- **Nothing to install:** a dev container for [GitHub Codespaces](https://codespaces.new/bilgin-kocak/first-print) and VS Code has Rust, the Stellar CLI and the packages, so `pnpm demo` runs right away.
- **An oracle whose keys are public:** a copy on testnet to be cheated. On the site you sign a false temperature with its keys. The contract that asks this oracle pays you, and the one that asks the witness doesn't.
- **Paris:** both highest temperatures of April 6 and 15, 2026 on the live oracle (attested-only), the airport's reports that Polymarket paid on and France's official record. We settled a bet of our own on each day by both.
- **Site:** opens with one question about US growth and its two official answers, 3.4% and 4.3%, and your browser settles it both ways in about 15 seconds. The first screen also says which bet takes money now and when the last day’s were settled. Under it are the two transactions in which our copy of Stellar Hedge, another author’s market, settled the same question. After a run the page reads the payment back from Horizon, Stellar’s public server, and it says so when testnet is slow. Below stand how often a later number changes an answer that was already paid, the questions to the live oracle and the bets that are open. Then you can rob a contract, and see how US growth is checked: each quarter with a question, and each official estimate with the answer it gives. For developers it says what the live oracle has today. Storm aid, the evening in Paris, the refused calls and most of the real cases are on a second page, `more.html`. Every result stands right under its button.
- **Video:** [a new one](https://bilgin-kocak.github.io/first-print/#watch) opens with the $119 bet on the evening in Paris, then shows our bet on both numbers and the robbery, in under two minutes. The site plays it by itself, without YouTube.
- **Storm aid:** a new contract, [`examples/aid`](examples/aid/src/lib.rs). A fund pays its money in, and each part of it names the official figures that decide it, for example half on the first bulletin and half on the final report. Nobody returns anything, and what can't become due any more goes back to the fund. `pnpm demo` and the live deployment paid it for Hurricane Patricia and Hurricane Melissa. On the site, choose a hurricane and the number to pay on, and your browser sends 200 USDC of test money to ten families.
- **Live oracle:** Hurricane Melissa's two pressures at landfall (attested-only).
- **README:** a third shorter. It says near the top how to run everything and why you don't have to trust our keys, and leaves the long tables to `docs/`.
- **Evidence:** what was paid and reported on two evenings in Paris, and how the airport's reports compare with the official record on all other days since 2025. The final report changed the pressure at landfall of 19 of 25 major hurricanes, three real programs pay by such a figure in three ways, and 43 GitHub accounts build weather insurance or disaster aid on Stellar.
- **Fixed:** `fp verify` no longer ends in "verified" when somebody has challenged the oracle's record, because no contract gets an answer from it then. "Check in your browser" reads the weather service's reports again after their archive moved to another address. A transaction that a testnet node took and no ledger has is sent again, and a file that bea.gov says isn't there is asked for six times. On the site, the robbery signs its false number only when both contracts have their money: before, the second one sometimes needed another try. A page that a browser had from before a publication could stay blank, because its scripts were gone: the site now keeps them for a day. A robbery that failed no longer writes over the next one, and the form for the confirmation file says so when a repository's default branch isn't `main`. Transactions offer up to 1 XLM for their place in a ledger and still pay the minimum when nobody competes: a busy testnet had turned one away. An answer from a testnet node that hasn't seen our last transaction yet no longer counts: it could stop `pnpm demo` with `tx_bad_seq`.
- **Documents:** who gains when a number is cancelled, what `FirstPrint` and `AsOf` answer after a version was voided, why a challenge is too cheap for production, and [what you trust when you ask the witness](docs/TRUST_MODEL.md#the-witness). Two reviewers checked every statement, and what was imprecise is corrected.

## December 27, 2026

- **New York's daily high:** two new series on the live oracle, the high temperature of New York and of Houston, with the evening's report, the next morning's and a corrected figure (attested-only). Every day two markets open on New York's next high, one on each report. An hourly job records the reports and settles them.
- **Site:** opens with a high that was corrected after the bets on it had been paid, and lets you bet on tomorrow's. The example on US growth stands with its versions.
- **Evidence:** how much is bet on the weather, how often a day's official high changed, and what Kalshi had paid on the days it did.
- **Revision cover:** a new contract, [`examples/cover`](examples/cover/src/lib.rs). Pay a price now, and it pays you in full if a later official figure changes an answer that was already paid. `pnpm demo` sells and settles one, and so did the live deployment.
- **Site:** pick a question that Kalshi has settled on US jobs or growth, see how close it was and how often such an answer changed, and buy cover on it on testnet.
- **Cover on a figure that isn't revised yet:** the live deployment sells cover on "Did the US add jobs in November 2026?" until January 8, 2027. The hourly job records the two revisions and settles it.
- **Site:** shorter. The note, the swap and the questions whose figures are out open on a click.
- **Site:** opening a market goes on when testnet loses an answer on the way. It asks the contract first, so nobody bets or collects twice.

## December 25, 2026

- **Your own contract:** copy one file, [`examples/first_print.rs`](examples/first_print.rs), and make one call. It works with every major version of `soroban-sdk` since 22, and needs no crate of ours.
- **Note and swap:** each side is paid by itself. An account that can't take the token no longer holds up the other side. Terms with a fallback date in the past, or on a figure with another number of decimals, are refused.
- **Demo:** the four attempts to cheat are sent for real and stay on the ledger as failed transactions. `pnpm demo` also runs on a Mac.
- **Live deployment:** an hourly job records the next official figures when they come out and settles the markets that wait for them. `pnpm live skip` tells the oracle that an estimate was cancelled, and `pnpm live rule` decides about a figure that somebody has challenged.
- **`fp verify`:** finds a posting by its date on Horizon, reads an old one from the history archive, and says why a check failed or which server didn't answer.
- **`fp markets`:** works out every answer a second time and fails if the oracle's differs.
- **Watcher:** refuses a scan of the Commerce account that misses a transaction, signs only what Horizon says about a posting, and doesn't propose a figure again that was thrown out after a challenge.
- **Site:** play the demo video, put a refused call on the ledger, and never lose a bet when an answer gets lost on the way. Everything fits on a phone that is 320 pixels wide.
- **Evidence:** what a later correction did to US pensions and savings bonds in 2000, how many of the largest markets on Kalshi and Polymarket already have a rule for one, and who builds prediction markets for Stellar.
- **Tests:** a tool puts mistakes into the contracts, one at a time, and the tests notice all 439 of them.
- **Documents:** architecture, contract interface, security and contributing guides. The stories and long tables moved from the README into `docs/`.

## December 24, 2026

- **Price feed:** a contract that shows the oracle through SEP-40. Another author's market settles through it without a change to its code.
- **New series on the live oracle:** PCE prices from the same hashed BEA documents, June 2025's jobs figures, and Hurricane Patricia's pressure at landfall. The last two are attested-only.
- **GDP-linked note and revision swap:** two more contracts that settle on the oracle.
- **Demo:** replays Q3 2025, whose advance estimate BEA cancelled.
- **Live markets** on the next jobs report and the next GDP release.
- **BEA's web page:** a second reader for the release, because BEA stops publishing the PDF in January 2027.
- **Site:** a new design, questions to the live oracle, bets from the browser, and attempts to cheat the live contracts.

## December 20 to 23, 2026

- The oracle and the market, with golden vectors that Rust and TypeScript share.
- The watcher from Commerce's posting to a signed claim, `fp verify`, `pnpm demo` and the explorer.
- The live deployment on testnet, a market on the third estimate of Q3 2026, and a watch for its posting.
