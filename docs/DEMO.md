# The demo

**[Watch the video](https://bilgin-kocak.github.io/first-print/#watch)** (1:46, with captions). The site plays [its own copy](demo/first-print.mp4).

The screens were recorded on Dec 31, 2026 on the published site. The two runs on testnet are sped up, and the video says how long each took. The charts and tables are drawn from the data in this repo. The voice is synthetic.

Every scene, and where to check it:

| Time | In the video | Check it yourself |
|---|---|---|
| 0:00 | April 15, 2026. A trader bets $119 on how warm Paris will get. One report from Charles de Gaulle airport says 22 °C, and the next one, half an hour later, says 16. Polymarket pays on the jump, as its rules say, and the trader makes $21,398. A complaint about possible tampering goes to the police. The official record says that the day's high was 18.9 °C. | [The airport's reports](../fixtures/paris/LFPG-20260415.csv) (their times are in UTC), [what was paid, what NPR reported, and France's record](EVIDENCE.md#two-evenings-in-paris) |
| 0:24 | First Print keeps both numbers, and a contract names the one it pays on before any money moves. | [Both numbers on the live oracle](DEPLOYMENTS.md#daily-highs-attested-only) |
| 0:32 | Did Paris reach 20 °C? A replay of that day, with test money: the page puts 100 XLM on each of the two numbers. The airport's report pays, and the official record doesn't. | [Settle it yourself](https://bilgin-kocak.github.io/first-print/more.html#paris) |
| 0:43 | Three keys sign every number on our oracle, any two are enough, and one person has them all. So here are the keys to a copy of it. | [Whom you have to trust](TRUST_MODEL.md#who-must-be-trusted-for-what) |
| 0:48 | The robbery. Two of those keys sign 60 °C, and the contract that asks this copy pays out. | [Rob both contracts yourself](https://bilgin-kocak.github.io/first-print/#keys) |
| 0:57 | The second contract asks the witness. It pays only if GitHub ran our public code, the code found the number in the official file, and GitHub signed it. No official file says 60 °C, so it keeps its money. | [What GitHub did sign](https://bilgin-kocak.github.io/first-print/#signed), [what the witness checks](TRUST_MODEL.md#the-witness) |
| 1:13 | US growth has one more check. The hash of BEA's report of November 25 and the memo on the Commerce Department's account on Stellar mainnet are the same 64 characters. | [Verify it in your browser](https://bilgin-kocak.github.io/first-print/#timeline), [every posting](../fixtures/commerce/postings.json) |
| 1:18 | Polymarket shows a volume of $34.7 million on cities' daily highs and lows for December 1 to 25, 2026. In 20 US cities, the evening's number for the day's high had changed by the next morning on 975 of 14,254 days, about one in fifteen. | [Both counts](EVIDENCE.md#bets-on-the-weather) |
| 1:31 | One call asks the oracle, in the contract that settled the two bets. | [Its code](../examples/aid/src/lib.rs), [use it in yours](../README.md#use-it-in-your-contract) |
| 1:36 | Four first numbers and the later ones: Paris, US growth, Hurricane Patricia and US jobs. | [Ask the live oracle](https://bilgin-kocak.github.io/first-print/#try) |
| 1:41 | Where to try it, and what this version is: testnet, test money, and one developer's keys. | [Whom you have to trust](TRUST_MODEL.md#who-must-be-trusted-for-what) |

<details>
<summary>The first video, of Dec 25, on US growth</summary>

[It is on YouTube](https://youtu.be/Be2tVrXFwQE) (1:30, with captions). Its settlements are those of the `pnpm demo` run of that day, and the bet was placed on a test copy of the open markets, so that their odds stay untouched.

| Time | In the video | Check it yourself |
|---|---|---|
| 0:00 | BEA reports on Q3 2026 twice. Growth was 3.4 percent on Oct 29 and 4.3 percent on Nov 25. | [First report](https://www.bea.gov/sites/default/files/2026-10/gdp3q26-adv.pdf), [second report](https://www.bea.gov/sites/default/files/2026-11/gdp3q26-2nd.pdf). BEA's server doesn't always have the second one; [our copy](../fixtures/bea/gdp3q26-2nd.pdf) has the same hash. |
| 0:11 | Our two test markets asked whether growth was above 4.0%. The one on the first print paid **NO**, the one on the second estimate paid **YES**. | [The same two markets in our newest run](../README.md#the-problem) |
| 0:19 | After 30 of 44 US jobs reports, a later estimate changed an answer that Kalshi had already paid. | [Every report](https://bilgin-kocak.github.io/first-print/#reports), [every question](EVIDENCE.md#a-revision-often-changes-an-answer-that-was-already-paid) |
| 0:27 | The oracle keeps every version, and a contract names the one it pays on. Two notes that differ only in that name paid 44 and 53 XLM, and a swap paid the 9 XLM between them. | [The two notes](https://bilgin-kocak.github.io/first-print/more.html#note) |
| 0:35 | The live oracle answers NO under the first print and YES under the second estimate. | [Ask it](https://bilgin-kocak.github.io/first-print/#try) |
| 0:44 | The Commerce Department's hash on Stellar mainnet. The browser hashes BEA's report and gets the same one. With one byte changed, it doesn't. | [Change one byte](https://bilgin-kocak.github.io/first-print/#tamper) |
| 0:56 | Six attempts to cheat the live contracts. Each is refused, and each is on testnet's ledger as a failed transaction. | [Try to cheat them](https://bilgin-kocak.github.io/first-print/more.html#attack) |
| 1:05 | A bet on the jobs figure for December 2026, which comes out on Jan 8, 2027. The browser makes a test account, so it takes no wallet. | [Bet on the next number](https://bilgin-kocak.github.io/first-print/#bets) |
| 1:17 | One call reads the oracle, in the contract that paid the two notes. | [The code](../README.md#use-it-in-your-contract) |
| 1:21 | The choice itself: pay on the first print, or on the second estimate. | |

</details>

## Show it live

The video leaves out most of this:

| On screen | What it shows |
|---|---|
| Explorer, **When reality gets revised, which version should your smart contract believe?** ([the top of the page](https://bilgin-kocak.github.io/first-print/)): "Settle it both ways" | The US government published two figures for growth in Q3 2026, 3.4% and 4.3%. Was it above 4.0%? The page puts 100 XLM on each figure into one contract. It pays nothing on the first print and 100 XLM on the second estimate. It takes about 15 seconds and no wallet. "Government hash" under each figure opens the Commerce Department's own posting on Stellar mainnet. |
| Explorer, **Don’t trust us? Take our keys.** ([`#keys`](https://bilgin-kocak.github.io/first-print/#keys)): choose a temperature, then "Rob both contracts" | Two owners each put 100 XLM into a contract that pays if Paris reached 50 °C. The browser signs your number with the published keys of a second oracle. The contract that asks this oracle pays you. The one that asks the witness keeps its money, because GitHub never signed that number. |
| Below it, open **What GitHub signed for 22 °C and 18.9 °C** ([`#signed`](https://bilgin-kocak.github.io/first-print/#signed)): "Check GitHub's signature" | The browser fetches the token that GitHub signed for 22 °C and 18.9 °C from testnet's ledger, checks the signature with GitHub's key, and finds the hashes of both numbers in the signed list. The hash of your made-up number isn't there. |
| Below that, open **Don’t trust our account? Use yours.** ([`#your-account`](https://bilgin-kocak.github.io/first-print/#your-account)) | Name a public repository of yours, and GitHub opens with a file of nine lines filled in. Once you commit it, GitHub reads the numbers again for your account, and the witness lists it. |
| Explorer, **Official numbers get corrected** ([`more.html#aid`](https://bilgin-kocak.github.io/first-print/more.html#aid)): "Send storm aid on testnet" | A hurricane's pressure is measured twice. The page puts 200 USDC of test money into a contract, half on each number, and the contract pays ten families what each number decides. It takes about half a minute and needs no wallet. After Hurricane Patricia the second half goes back to the fund, and after Melissa both halves go out. Both numbers of these storms are out, so one call decides both halves. In a new storm the first half would go out that day. |
| Explorer, **The bet paid on 22 °C. The record says 18.9 °C.** ([`more.html#paris`](https://bilgin-kocak.github.io/first-print/more.html#paris)): "Settle a test bet both ways" | On April 15, 2026 one report from a Paris airport jumped to 22 °C, and Polymarket paid on it. The page opens a bet with 100 XLM on each of the day's two numbers. Did it reach 20 °C? The airport's report says yes and pays. The official record says no, and that money goes back. |
| Explorer, **Bet on a number that isn’t out yet** ([`#bets`](https://bilgin-kocak.github.io/first-print/#bets)) | Two markets a day on New York's high, one on the evening's report and one on the next morning's, and markets on the next US jobs and growth figures. "Check in your browser" reads the weather service's reports and compares them with the oracle. |
| Terminal: `pnpm fp verify 2026-10-29`, then `pnpm fp verify 2026-11-25` | The check without the page. The memo, the hash of BEA's PDF and the extracted figure match twice: **3.4%** in the advance estimate, **4.3%** in the second. The live oracle holds the same values. Anyone can run this. |
| [The Commerce account](https://stellar.expert/explorer/public/account/GAZT5K7U6TA6EDYLRDULSTMXMLJQP3WN77MCC2Y6FZUTFWKSOYSXWTY2) on StellarExpert (mainnet) | The official postings are payments from the account to itself with a hash memo. They are buried under spam payments from other accounts. |
| Explorer, **Change the rule and the answer changes** ([`#try`](https://bilgin-kocak.github.io/first-print/#try)): "Hurricanes" | A hurricane's pressure flips the answer the same way, and a real bond paid Mexico by it. |
| Explorer, **US growth is checked against the government’s own hash** ([`#timeline`](https://bilgin-kocak.github.io/first-print/#timeline)): "Verify in your browser" on both versions | The browser hashes BEA's PDF and fetches the memo from Horizon mainnet. The file's red pattern lands on the memo's blue one and they merge. |
| Explorer, **Change one byte and nothing lines up** ([`#tamper`](https://bilgin-kocak.github.io/first-print/#tamper)) | An edited PDF has another hash than the one Commerce posted, so it is refused. |
| Explorer, **Now try to cheat the contract** ([`more.html#attack`](https://bilgin-kocak.github.io/first-print/more.html#attack)): "Send it anyway" | Six attempts to cheat the live contracts, for example a new figure for the first print, or one signature where two are needed. Each is refused, and each stays on testnet's ledger as a failed transaction. |
| Explorer, **When it’s close, half of the paid answers change** ([`#often`](https://bilgin-kocak.github.io/first-print/#often)): "Buy cover on testnet" | A contract that covers an answer that was already paid. June 2025's jobs figure was revised across the line, so the cover costs 33 XLM and pays 100, within a minute. "Cover a number that hasn’t been revised yet" is on November 2026's jobs figure, which the US revises on Jan 8 and Feb 5, 2027. |
| Explorer, **Who needs this** ([`#cases`](https://bilgin-kocak.github.io/first-print/#cases)) | Who builds for this on Stellar, and two real cases with two figures each: Mexico's storm bond and a prediction market. |
| Explorer, **Markets that named their version first** ([`more.html#markets`](https://bilgin-kocak.github.io/first-print/more.html#markets)) | The demo's five markets. One was challenged with a bond, so the value froze and the market refunded both sides instead of paying on it. [DEPLOYMENTS.md](DEPLOYMENTS.md#last-pnpm-demo-run-testnet) has the transactions. |
| Explorer, **A market built for token prices settles on it too** ([`more.html#outside`](https://bilgin-kocak.github.io/first-print/more.html#outside)) | Stellar Hedge is another author's market. We gave its published contracts our price feed and changed none of their code. The same question settled NO on the first print and YES on the second estimate. |
| Explorer, **Open this market on testnet** ([`#open`](https://bilgin-kocak.github.io/first-print/#open)). Start it early: it takes about a minute. | A new market, opened, settled and paid from the browser. Every step links to its transaction. |
| [LIVE_CAPTURE.md](LIVE_CAPTURE.md) | **Only what happened:** the watcher's log for the third estimate of Q3 2026, with UTC times, and how its market settled. Commerce hadn't posted the hash by the market's deadline on Dec 28, so every stake was refunded. |

## Show your own run

1. `pnpm demo` writes `deployments/testnet.json`. It takes six to ten minutes.
2. `pnpm readme` refreshes the tables in the README and in [DEPLOYMENTS.md](DEPLOYMENTS.md).
3. `pnpm web` serves the explorer. http://localhost:5173/?deployment=testnet.json shows only the run you just made. The hosted copy shows the committed deployments, so it has your run only once that is pushed to `main`.

Every step also works in the terminal:
- `pnpm fp markets --deployment deployments/testnet.json` shows the demo's five markets and their state on chain. Plain `pnpm fp markets` shows the live ones.
- The `Summary` table at the end of `pnpm demo` lists every step with its explorer link.
- `pnpm verify:fixtures` shows all 16 documents and their hash matches offline.

Check two things before you start:
- `pnpm fp verify 2026-11-25` exits 0 against the live oracle. Add `--deployment deployments/testnet.json` to check your own run's oracle. A testnet reset deletes it, so rerun `pnpm demo` if those oracle rows fail.
- `pnpm readme --check` prints ✅ for every document.
