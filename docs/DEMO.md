# The 90-second demo

A script for a short screen recording. It has every scene of SPEC §12, and opens on two payments that differ. Everything shown comes from a real run. Before you record:

1. `pnpm demo` writes `deployments/testnet.json`. It takes six to eight minutes.
2. `pnpm readme` refreshes the tables in the README and in [DEPLOYMENTS.md](DEPLOYMENTS.md).
3. `pnpm web` serves the explorer at http://localhost:5173. The hosted copy at https://bilgin-kocak.github.io/first-print/ shows the committed deployments, so it has your run only once that is pushed to `main`.

Then open three tabs:
- the explorer;
- the Commerce account on StellarExpert (mainnet): https://stellar.expert/explorer/public/account/GAZT5K7U6TA6EDYLRDULSTMXMLJQP3WN77MCC2Y6FZUTFWKSOYSXWTY2;
- a terminal at the repo root.

| Time | On screen | Say or do |
|---|---|---|
| 0:00–0:12 | Explorer, **One note, two coupons** ([`#note`](https://bilgin-kocak.github.io/first-print/#note)) | *"Two contracts on Stellar. Same country, same quarter, same government source. One paid 44 XLM. The other paid 53. Both paid the right amount. Let me show you why."* |
| 0:12–0:25 | The Commerce account. Scroll past the spam payments to a hash-memo self-payment. | *"The US government published two different growth figures for the same quarter. Both are authentic. Both are recorded on Stellar. First Print lets a smart contract decide in advance which one counts."* |
| 0:25–0:38 | Terminal: `pnpm fp verify 2026-10-29`, then `pnpm fp verify 2026-11-25` | The memo, the hash of BEA's PDF and the extracted figure match twice: **3.4%** in the advance estimate, **4.3%** in the second. The oracle on testnet holds the same values. Anyone can run this. |
| 0:38–0:50 | Explorer, **Change the rule and the answer changes** ([`#try`](https://bilgin-kocak.github.io/first-print/#try)). Then press "Hurricanes". | The live oracle answers *"above 4.0%?"* under four rules: **NO** on the first print, **YES** on the second estimate. A hurricane's pressure flips the same way, and a real bond paid Mexico by it. |
| 0:50–1:00 | Explorer, **After 30 of 44 jobs reports…** ([`#often`](https://bilgin-kocak.github.io/first-print/#often)) | This isn't rare. A later estimate changed an answer that Kalshi had already paid, after 30 of 44 jobs reports and 11 of 22 quarters. |
| 1:00–1:12 | Explorer, **Now try to cheat the contract** ([`#attack`](https://bilgin-kocak.github.io/first-print/#attack)): press "Try all 6" | The live contracts refuse all six. Overwriting the first print gives `LabelExists`. Publishing without the attestors gives `ThresholdNotMet`. |
| 1:12–1:22 | Explorer, **Now bet on a number that isn't out yet** ([`#next`](https://bilgin-kocak.github.io/first-print/#next)): bet YES on the first print and NO on the next estimate | One question, two markets, and a figure that nobody has yet. No wallet: the browser makes a test account, and the bet is a real testnet transaction. |
| 1:22–1:30 | The top of the explorer | *"Official numbers get revised. Now Stellar contracts can choose which version they believe, before the money moves."* |

## If there is more time

| On screen | What it shows |
|---|---|
| Explorer, **Every version stays, and you can check each one** ([`#timeline`](https://bilgin-kocak.github.io/first-print/#timeline)): "Verify in your browser" on both versions, then "Change one byte" | The browser hashes BEA's PDF and fetches the memo from Horizon mainnet. The file's red pattern lands on the memo's blue one and they merge. With one byte changed they come apart. |
| Explorer, **Who needs this** ([`#cases`](https://bilgin-kocak.github.io/first-print/#cases)) | Four real cases with two figures each: a prediction market, Argentina's bonds, a storm bond, and a token on Ethereum. |
| Explorer, **Markets that named their version first** ([`#markets`](https://bilgin-kocak.github.io/first-print/#markets)) | The demo's five markets. One was challenged with a bond, so the value froze and the market refunded both sides instead of paying on it. In [DEPLOYMENTS.md](DEPLOYMENTS.md#last-pnpm-demo-run-testnet) these are the rows 4d. |
| Explorer, **A market built for token prices settles on it too** ([`#outside`](https://bilgin-kocak.github.io/first-print/#outside)) | Stellar Hedge is another author's market. We gave its published contracts our price feed and changed none of their code. The same question settled NO on the first print and YES on the second estimate. |
| Explorer, **Now try to cheat the contract** ([`#attack`](https://bilgin-kocak.github.io/first-print/#attack)): "Send it anyway" on a refused try | About ten seconds later the refusal is on testnet's ledger. The link opens the failed transaction. |
| Explorer, **Open this market on testnet** ([`#open`](https://bilgin-kocak.github.io/first-print/#open)). Start it before you record: it takes about a minute. | A new market, opened, settled and paid from the browser. Every step links to its transaction. |
| [LIVE_CAPTURE.md](LIVE_CAPTURE.md) | **Only what happened:** the watcher's log for the third estimate of Q3 2026, with UTC times, and how its market settled. If Commerce hasn't posted that hash, the market refunds everyone on Dec 28, and the log says so. |

## Without the web app

Every step also works in the terminal:
- `pnpm fp markets --deployment deployments/testnet.json` shows the demo's five markets and their state on chain. Plain `pnpm fp markets` shows the live ones.
- The `9. Summary` table at the end of `pnpm demo` lists every step with its explorer link.
- `pnpm verify:fixtures` shows all 16 documents and their hash matches offline.

## Checks before recording

- `pnpm fp verify 2026-11-25` exits 0 against the live oracle. Add `--deployment deployments/testnet.json` to check your own run's oracle. A testnet reset deletes it, so rerun `pnpm demo` if those oracle rows fail.
- `pnpm readme --check` prints ✅ for every document.
- http://localhost:5173/?deployment=testnet.json shows only the run you just made.
