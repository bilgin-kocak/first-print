# The 90-second demo

A script for a short screen recording, following SPEC §12. Everything shown comes from a real run. Prepare it beforehand, because `pnpm demo` takes about six minutes:

1. `pnpm demo` writes `deployments/testnet.json`.
2. `pnpm readme` refreshes the README tables.
3. `pnpm web` serves the explorer at http://localhost:5173. The hosted copy at https://bilgin-kocak.github.io/first-print/ shows the committed deployments, so it reflects your run only once it is pushed to `main`.

Then open three tabs:
- the Commerce account on StellarExpert (mainnet): https://stellar.expert/explorer/public/account/GAZT5K7U6TA6EDYLRDULSTMXMLJQP3WN77MCC2Y6FZUTFWKSOYSXWTY2;
- the explorer;
- a terminal at the repo root.

| Time | On screen | Say or do |
|---|---|---|
| 0:00–0:10 | The Commerce account on StellarExpert. Scroll past the spam payments to a hash-memo self-payment. | *"The US government published two different GDP figures for the same quarter. Both are authentic. Both are recorded on Stellar. One pays YES. The other pays NO. First Print lets a smart contract decide in advance which one counts."* |
| 0:10–0:25 | Terminal: `pnpm fp verify 2026-10-29`, then `pnpm fp verify 2026-11-25` | The Commerce memo, the BEA PDF's SHA-256 and the extraction give two ✅ matches: **3.4%** (advance) and **4.3%** (second). The oracle rows show the same values stored on testnet. Anyone can run this. |
| 0:25–0:40 | Explorer, **Proof**, Q3 2026: click "Verify in your browser" on both versions | The browser hashes the PDF with `crypto.subtle` and fetches the memo from Horizon mainnet. The file's red pattern lands on the memo's blue one and they merge: same match, no First Print server involved. |
| 0:40–0:55 | Explorer, **Try it**: *"Was Q3 2026 real GDP growth above 4.0%?"*. Move the threshold, then load the Q1 2026 example. Then **Markets**: Market A (`FirstPrint`) and Market B (`Label(SECOND)`) | The live oracle answers the same question under four rules: **NO** on the first print, **YES** on the second estimate. Q1 2026 flips twice. The two markets settled that way on testnet: click a settle transaction to open StellarExpert. |
| (optional) | Explorer, **In 2025 a market settled before its number existed** | BEA cancelled the advance estimate for Q3 2025. A market that had named it settled anyway, on the figure BEA had last published for the quarter before. BEA's first figure a month later gave the opposite answer. Replayed on testnet, the market that names the cancelled estimate refunds everyone. |
| (optional) | Explorer, **One note, two coupons**: two notes with the same terms except the policy | $44,000 or $53,000 on a $1,000,000 note. The rates come from two contracts that paid 44 and 53 XLM on testnet. A swap between the same two parties paid the 9 XLM between them. |
| (optional) | Explorer, **A market built for token prices settles on it too** | Stellar Hedge is another author's market. We gave its published contracts our price feed and changed none of their code. The same question settled NO on the first print and YES on the second estimate. |
| (optional) | Explorer, **Open this market on testnet**: pick a side and click "Open the market". Start it before recording, because it takes about a minute. | A new market on testnet, opened and settled from the browser with no wallet. Every step links to its transaction. |
| 0:55–1:10 | Explorer, **Change one byte and nothing lines up**: click "Change one byte". Then **Now try to cheat the contract**: click "Try all 6". | The two patterns come apart: one changed byte matches no Commerce memo. The live contracts then refuse all six attempts: overwriting the first print gives `LabelExists`, publishing without the attestors gives `ThresholdNotMet`. The README's demo table has the same refusals from the run, rows 4a–4c. |
| 1:10–1:20 | Explorer, **Markets**: Market C, and the README's rows 4d | Q2 2026 ADV was challenged with a bond, so it froze. Market C went **void** and refunded both sides instead of paying on a disputed value. The admin then voided the record and the challenger got the bond back. |
| 1:20–1:25 | [LIVE_CAPTURE.md](LIVE_CAPTURE.md) or the README's live section | **Only if it happened:** the Dec 23 third estimate, captured by the watcher with UTC timestamps, and the live THIRD market settling. If Commerce hadn't posted yet, say so; the page shows the state honestly. |
| 1:25–1:30 | The README's first table | *"Every official number gets revised. Now Stellar contracts can choose which version they believe, before the money moves."* |

## Without the web app

Every step also works in the terminal:
- `pnpm fp markets --deployment deployments/testnet.json` shows the demo's five markets and their on-chain state (plain `pnpm fp markets` shows the live THIRD market);
- the `9. Summary` table at the end of `pnpm demo` lists every step with its explorer link;
- `pnpm verify:fixtures` shows all 16 documents and their hash matches offline.

## Checks before recording

- `pnpm fp verify 2026-11-25` exits 0 against the live oracle. Add `--deployment deployments/testnet.json` to check your own run's oracle; a testnet reset deletes it, so rerun `pnpm demo` if those oracle rows fail.
- `pnpm readme --check` prints ✅.
- http://localhost:5173/?deployment=testnet.json shows only the run you just made.
