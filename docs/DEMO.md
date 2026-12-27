# The 90-second demo

**[Watch the video](https://youtu.be/Be2tVrXFwQE)** (1:30, with captions).

The screens were recorded on Dec 25, 2026: the live page, StellarExpert and BEA's reports. The charts are drawn from the data in this repo, and the settlements are those of the `pnpm demo` run of that day. The bet was placed on a test copy of the open markets, so that their odds stay untouched. The voice is synthetic.

Every scene, and where to check it:

| Time | In the video | Check it yourself |
|---|---|---|
| 0:00 | BEA reports on Q3 2026 twice. Growth was 3.4 percent on Oct 29 and 4.3 percent on Nov 25. | [First report](https://www.bea.gov/sites/default/files/2026-10/gdp3q26-adv.pdf), [second report](https://www.bea.gov/sites/default/files/2026-11/gdp3q26-2nd.pdf) |
| 0:11 | Our two test markets asked whether growth was above 4.0%. The one on the first print paid **NO**, the one on the second estimate paid **YES**. | [Their transactions](../README.md#what-has-settled) |
| 0:19 | After 30 of 44 US jobs reports, a later estimate changed an answer that Kalshi had already paid. | [Every report](https://bilgin-kocak.github.io/first-print/#reports), [every question](EVIDENCE.md#a-revision-often-changes-an-answer-that-was-already-paid) |
| 0:27 | The oracle keeps every version, and a contract names the one it pays on. Two notes that differ only in that name paid 44 and 53 XLM, and a swap paid the 9 XLM between them. | [The two notes](https://bilgin-kocak.github.io/first-print/#note) |
| 0:35 | The live oracle answers NO under the first print and YES under the second estimate. | [Ask it](https://bilgin-kocak.github.io/first-print/#try) |
| 0:44 | The Commerce Department's hash on Stellar mainnet. The browser hashes BEA's report and gets the same one. With one byte changed, it doesn't. | [Change one byte](https://bilgin-kocak.github.io/first-print/#tamper) |
| 0:56 | Six attempts to cheat the live contracts. Each is refused, and each is on testnet's ledger as a failed transaction. | [Try to cheat them](https://bilgin-kocak.github.io/first-print/#attack) |
| 1:05 | A bet on the jobs figure for December 2026, which comes out on Jan 8, 2027. The browser makes a test account, so it takes no wallet. | [Bet on the next number](https://bilgin-kocak.github.io/first-print/#next) |
| 1:17 | One call reads the oracle, in the contract that paid the two notes. | [The code](../README.md#use-it-in-your-contract) |
| 1:21 | The choice itself: pay on the first print, or on the second estimate. | |

## Show it live

Open the links above in their order. These add what the video leaves out:

| On screen | What it shows |
|---|---|
| Explorer, **Bet on tomorrow’s high in New York** ([`#weather`](https://bilgin-kocak.github.io/first-print/#weather)) | What people bet on every day, with one market on the evening's report and one on the next morning's. The page opens with a day in Houston whose high was corrected after the bets on it had been paid. "Check in your browser" reads the weather service's reports and compares them with the oracle. These markets opened after the video was made. |
| Terminal: `pnpm fp verify 2026-10-29`, then `pnpm fp verify 2026-11-25` | The check without the page. The memo, the hash of BEA's PDF and the extracted figure match twice: **3.4%** in the advance estimate, **4.3%** in the second. The live oracle holds the same values. Anyone can run this. |
| [The Commerce account](https://stellar.expert/explorer/public/account/GAZT5K7U6TA6EDYLRDULSTMXMLJQP3WN77MCC2Y6FZUTFWKSOYSXWTY2) on StellarExpert (mainnet) | The official postings are payments from the account to itself with a hash memo. They are buried under spam payments from other accounts. |
| Explorer, **Change the rule and the answer changes** ([`#try`](https://bilgin-kocak.github.io/first-print/#try)): "Hurricanes" | A hurricane's pressure flips the answer the same way, and a real bond paid Mexico by it. |
| Explorer, **US growth is checked against the government’s own hash** ([`#timeline`](https://bilgin-kocak.github.io/first-print/#timeline)): "Verify in your browser" on both versions | The browser hashes BEA's PDF and fetches the memo from Horizon mainnet. The file's red pattern lands on the memo's blue one and they merge. |
| Explorer, **When it’s close, half of the paid answers change** ([`#often`](https://bilgin-kocak.github.io/first-print/#often)): "Buy 100 XLM of cover", then "See cover pay out in a minute" | A contract that covers an answer that was already paid. The first offer is on November 2026's jobs figure, which the US revises on Jan 8 and Feb 5, 2027. The second is on past questions: June 2025's figure was revised across the line, so the cover costs 33 XLM and pays 100 within a minute. |
| Explorer, **Who needs this** ([`#cases`](https://bilgin-kocak.github.io/first-print/#cases)) | Three real cases with two figures each: a prediction market, Argentina's bonds and a storm bond. Below them, a token on Ethereum and the pensions the US corrected. |
| Explorer, **Markets that named their version first** ([`#markets`](https://bilgin-kocak.github.io/first-print/#markets)) | The demo's five markets. One was challenged with a bond, so the value froze and the market refunded both sides instead of paying on it. In [DEPLOYMENTS.md](DEPLOYMENTS.md#last-pnpm-demo-run-testnet) these are the rows 4d. |
| Explorer, **A market built for token prices settles on it too** ([`#outside`](https://bilgin-kocak.github.io/first-print/#outside)) | Stellar Hedge is another author's market. We gave its published contracts our price feed and changed none of their code. The same question settled NO on the first print and YES on the second estimate. |
| Explorer, **Open this market on testnet** ([`#open`](https://bilgin-kocak.github.io/first-print/#open)). Start it early: it takes about a minute. | A new market, opened, settled and paid from the browser. Every step links to its transaction. |
| [LIVE_CAPTURE.md](LIVE_CAPTURE.md) | **Only what happened:** the watcher's log for the third estimate of Q3 2026, with UTC times, and how its market settled. If Commerce hasn't posted that hash, the market refunds everyone on Dec 28, and the log says so. |

## Show your own run

1. `pnpm demo` writes `deployments/testnet.json`. It takes six to eight minutes.
2. `pnpm readme` refreshes the tables in the README and in [DEPLOYMENTS.md](DEPLOYMENTS.md).
3. `pnpm web` serves the explorer. http://localhost:5173/?deployment=testnet.json shows only the run you just made. The hosted copy shows the committed deployments, so it has your run only once that is pushed to `main`.

Every step also works in the terminal:
- `pnpm fp markets --deployment deployments/testnet.json` shows the demo's five markets and their state on chain. Plain `pnpm fp markets` shows the live ones.
- The `9. Summary` table at the end of `pnpm demo` lists every step with its explorer link.
- `pnpm verify:fixtures` shows all 16 documents and their hash matches offline.

Check two things before you start:
- `pnpm fp verify 2026-11-25` exits 0 against the live oracle. Add `--deployment deployments/testnet.json` to check your own run's oracle. A testnet reset deletes it, so rerun `pnpm demo` if those oracle rows fail.
- `pnpm readme --check` prints ✅ for every document.
