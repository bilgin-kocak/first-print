# Changelog

What changed for someone who uses the contracts, the commands or the site. There are no numbered releases yet: a contract on testnet is known by the hash of its code, which GitHub has signed ([how to check](README.md#check-that-the-live-oracle-runs-this-code)).

The code of the oracle and of the market is the same since the live ones were deployed on December 21, 2026, and that of the price feed since December 24.

## December 31, 2026

- **Storm aid:** a new contract, [`examples/aid`](examples/aid/src/lib.rs). A fund pays its money in, and each part of it names the official figures that decide it, for example half on the first bulletin and half on the final report. Nobody returns anything, and what can't become due any more goes back to the fund. `pnpm demo` and the live deployment paid it for Hurricane Patricia and Hurricane Melissa.
- **Site:** opens with it. Choose a hurricane and the number to pay on, and your browser sends 200 USDC of test money to ten families in about half a minute. All the bets on numbers that aren't out yet stand in one section, and the page is shorter.
- **Live oracle:** Hurricane Melissa's two pressures at landfall (attested-only).
- **README:** a third shorter. It opens with two storms, says in which order to read the code, and leaves the long tables to `docs/`.
- **Evidence:** the final report changed the pressure at landfall of 19 of 25 major hurricanes, three real programs pay by such a figure in three ways, and 43 GitHub accounts build weather insurance or disaster aid on Stellar.
- **Documents:** what `FirstPrint` and `AsOf` answer after a version was voided, and why a challenge is too cheap for production.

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
