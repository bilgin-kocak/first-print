<img src="docs/brand/logo.svg" alt="First Print logo" width="96" align="right">

# First Print

[![Tests and checks on every change](https://github.com/bilgin-kocak/first-print/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/bilgin-kocak/first-print/actions/workflows/ci.yml)

**Official numbers get corrected, often after a contract has paid on them. First Print keeps every version on Stellar, so a contract can name the one it pays on before any money moves.**

> *When reality gets revised, which version should your smart contract believe?*

[![The site's first screen: the temperature at a Paris airport on the evening of April 15, 2026, with a jump to 22 °C at 21:30. The bet paid on 22 °C, and the official record says 18.9 °C.](docs/screenshots/hero.png)](https://bilgin-kocak.github.io/first-print/)

**[Settle that bet both ways](https://bilgin-kocak.github.io/first-print/)** (half a minute on testnet, no wallet) · **[Rob a contract with our keys](https://bilgin-kocak.github.io/first-print/#keys)** · **[Watch the demo](https://youtu.be/Be2tVrXFwQE)** (90 seconds) · **[Use it in your contract](#use-it-in-your-contract)** · **[Run it yourself](#quickstart)**

<!-- BEGIN generated:audience -->

**Who needs it:** anyone whose contract pays on an official number, because it has to say which version of the number counts. On GitHub, **62 accounts have a repository for a prediction market on Stellar**, and **43 for crop or weather insurance or for disaster aid** ([how we counted](docs/EVIDENCE.md#who-builds-markets-on-stellar-and-what-chainlinks-feeds-give-them)).

<!-- END generated:audience -->

It runs on Stellar testnet. One developer holds the oracle's keys, so there is also [a contract that doesn't take their word](#a-contract-that-doesnt-take-our-word). No outside project uses it yet ([what's real and what's simplified](#whats-real-and-whats-simplified)).

## The problem

<!-- BEGIN generated:paris -->

**One evening, two temperatures.** On Apr 15, 2026 Paris's main airport reported 16 °C at 21:00, **22 °C** at 21:30, and 16 °C again at 22:00. Polymarket [paid on 22 °C](https://polymarket.com/event/highest-temperature-in-paris-on-april-15-2026): $590,527 had been traded on that day's high, and its rule ignores later corrections. A complaint “about possible tampering with its equipment” [went to the airport police](https://www.gpb.org/news/2026/04/24/french-police-probe-suspected-weather-device-tampering-after-odd-polymarket-bet), France's weather service said. Its checked record for the day says **18.9 °C**. On Apr 6, 2026 Polymarket had [paid on 21 °C](https://polymarket.com/event/highest-temperature-in-paris-on-april-6-2026), and the record says 17.8 °C ([both evenings](docs/EVIDENCE.md#two-evenings-in-paris)).

First Print keeps both numbers on Stellar. On testnet we settled a bet on each day by both of them, with 100 XLM on each. The question was the same: did it reach 20 °C?

| Paris | By the airport's reports | By the checked record | Settled in |
|---|---|---|---|
| Apr 6, 2026 | 21 °C: **YES**, paid 100 XLM | 17.8 °C: **NO**, 100 XLM went back | [`1d3c39036c…`](https://stellar.expert/explorer/testnet/tx/1d3c39036c5df8398aaa8d4329343c7f6d44b0dc524ac8c3f7956ecc48130a8e) |
| Apr 15, 2026 | 22 °C: **YES**, paid 100 XLM | 18.9 °C: **NO**, 100 XLM went back | [`17ec465787…`](https://stellar.expert/explorer/testnet/tx/17ec46578797d7cfda71ad985b69d09f2558664875ca006ce95412ae8fe0e765) |

The days, the numbers and what Polymarket paid are real. Both sides of our bets are test accounts. Neither the airport nor the weather service posts a hash, so these numbers are attested-only. That is why the bets took them from [a contract that also asks GitHub](#a-contract-that-doesnt-take-our-word).

<!-- END generated:paris -->

<!-- BEGIN generated:often -->

**It isn't only Paris.** Official numbers get corrected all the time, and people are paid on the first one:

- **Temperatures.** In 20 US cities, the day's high in the evening report was another one by the next morning on **975 of 14,254 days** ([where and when](docs/EVIDENCE.md#bets-on-the-weather)). From 2026-12-01 to 2026-12-25, people traded $34.7 million on such highs on Polymarket.
- **Jobs and growth.** After **30 of 44 US jobs reports** and **11 of 22 quarters** of growth, a later estimate changed an answer that Kalshi had already paid ([every question](docs/EVIDENCE.md#a-revision-often-changes-an-answer-that-was-already-paid)).
- **Hurricanes.** Of 25 major ones that came ashore since 2015, **19 got another strength** in the final report, months after the first bulletin ([every storm](docs/EVIDENCE.md#how-often-the-final-report-differs)).

<!-- END generated:often -->

**The US government stands behind each version of its growth figure**, and has put a hash of each one on Stellar. Its Bureau of Economic Analysis (BEA) normally estimates a quarter's growth three times. Two markets on testnet asked the same question about Q3 2026. One paid NO, the other paid YES, and both were right:

<!-- BEGIN generated:problem -->

| Q3 2026 estimate | Released by BEA | Real GDP growth | SHA-256 of BEA's PDF = Commerce's memo | “Above 4.0%?” on testnet |
|---|---|---|---|---|
| Advance | 2026-10-29 12:30 UTC | **3.4%** | ✅ [`43eb3ff0c3…`](https://stellar.expert/explorer/public/tx/43eb3ff0c30c09630cb2a9eae95c25bfb56ed52eb32d43ba8842404a7da354a3) on Stellar mainnet | **NO**, settled in [`b254bad72b…`](https://stellar.expert/explorer/testnet/tx/b254bad72b820ec0cca83c4c2d179a69db043bce1d66ae91f80f46995d07399d) |
| Second | 2026-11-25 13:30 UTC | **4.3%** | ✅ [`1380dc13b6…`](https://stellar.expert/explorer/public/tx/1380dc13b6042fd7249a8e86ba6b67dfae1adcc7ceaea9d930fd7c5a9844c7f3) on Stellar mainnet | **YES**, settled in [`583d7cd7b3…`](https://stellar.expert/explorer/testnet/tx/583d7cd7b39ae9ac857e0e581275481d28670f2578449e62b40e1884af0c9a0c) |

<!-- END generated:problem -->

A contract that asks "what was Q3 growth?" without saying *which* estimate can pay either side, depending on the day it settles.

<!-- BEGIN generated:cases -->

| Real money, without First Print | One figure | The other figure |
|---|---|---|
| **Storm insurance.** [Mexico's $100 million bond](docs/EVIDENCE.md#the-bond-that-waited) named the final report, and waited 101 days for it. | 920 mb that evening: would be **$100 million** | 932 mb in the final report: **$50 million** paid |
| **Bonds linked to growth.** [Did Argentina owe](docs/EVIDENCE.md#it-has-already-been-to-court) its bondholders for 2013? Growth was 2.93%. The target was written in old prices, and one clause could be read two ways. | Target 3.22%: **nothing** owed | Target 1.26%: about **€1.33 billion** owed, two courts said |
| **Prediction markets.** [Kalshi asked](docs/EVIDENCE.md#in-2025-a-market-settled-before-its-number-existed): “Will real GDP increase by more than 4.0% in Q3 2025?” The estimate that its rule named was cancelled, and the market settled on the number of the quarter before. | 3.8%, for Q2 2025: settled **NO** | 4.3%, a month later: would be **YES** |

The same choice is in the terms of $2.19 trillion of US inflation-protected bonds, in the terms behind [**98.8% of everything traded on Kalshi**](docs/EVIDENCE.md#market-terms-already-say-that-later-revisions-dont-count), and in the rules of Polymarket events with **$3.8 billion** traded in a year. There it is [a sentence](docs/EVIDENCE.md#the-rule-is-usually-a-sentence) that people apply. A contract can't read a sentence. First Print makes the version a contract parameter, and the oracle enforces it.

<!-- END generated:cases -->

## Why Stellar

- **The government's hashes are already here.** Since August 2025 the US Department of Commerce ([`GAZT5K…XWTY2`](https://stellar.expert/explorer/public/account/GAZT5K7U6TA6EDYLRDULSTMXMLJQP3WN77MCC2Y6FZUTFWKSOYSXWTY2)) has posted the SHA-256 of BEA's growth reports on Stellar mainnet, as `MEMO_HASH` payments to itself.
- **A hash alone can't settle anything.** The postings are buried under spam from other accounts, a Soroban contract can't read a payment's memo, and a hash is a fingerprint, not a figure. First Print filters out the spam, matches each memo to BEA's document, and stores the figure where a contract can read it.

<!-- BEGIN generated:stellar -->

- **The foundation named the uses.** Of Commerce's first posting it [wrote](https://stellar.org/blog/foundation-news/department-of-commerce-posts-gdp-data-on-stellar): “Having this data onchain also makes real-world data available for DeFi.” It quoted “real-time prediction markets for macroeconomic developments” and “tokenized government bonds”.
- **A price feed answers another question.** Chainlink and Pyth distribute the latest values on some chains, and a latest value [doesn't say which estimate it is](docs/EVIDENCE.md#a-feed-gives-the-latest-number-not-the-estimate). On Stellar, Chainlink's feeds cover [“nine assets at the time of writing, all priced against USD”](https://stellar.org/blog/developers/ways-to-read-chainlink-prices-on-stellar-data-feeds-and-data-streams): no growth, no jobs, no storms.

<!-- END generated:stellar -->

## How it works

```mermaid
flowchart LR
  BEA["BEA publishes the release PDF"] --> COM["Commerce posts sha256(PDF)<br/>as a MEMO_HASH self-payment<br/>(Stellar mainnet)"]
  COM --> W["Watcher: official posting?<br/>download PDF, sha256 = memo?<br/>extract the figures"]
  W -->|"refuse on any mismatch<br/>or ambiguity"| X["nothing proposed"]
  W --> S["Attestors sign the<br/>canonical claim (2 of 3)"]
  S --> O["Oracle (Soroban, testnet)<br/>append-only versions:<br/>ADV → SECOND → THIRD"]
  O -->|"challenge window passes"| F["Final"]
  O -->|"challenge + bond"| D["Disputed: admin keeps or voids"]
  F --> M["Your contract:<br/>resolve(series, period, policy)"]
  F --> V["Witness contract:<br/>answers only if GitHub<br/>confirmed the figure"]
  G["GitHub runs our public code:<br/>reads the document again"] -->|"signed token"| V
  V --> M
```

1. The **watcher** keeps only official postings: payments from the Commerce account to itself with a hash memo. It downloads BEA's PDF, checks that its SHA-256 equals the memo, and extracts real GDP growth and PCE inflation. If anything is missing, unknown or ambiguous, it refuses.
2. The **attestors** sign a claim that binds the network, the oracle, the figure, its version, the document's hash and the posting. Anyone may submit it.
3. The **oracle** stores the version as `Proposed`, and it reads as `Final` once the challenge window has passed. Until then anyone can dispute it, and the admin keeps it or voids it. No call changes a stored value or deletes a record: a revision is always a new version.
4. **Any contract** asks for the version it named when it was created:

<!-- BEGIN generated:policies -->

| Policy | Answers with | Until then | Who writes this rule by hand today |
|---|---|---|---|
| `FirstPrint` | The first estimate that wasn't cancelled, once it is `Final` | `Pending`. If a dispute voids the first print, the answer waits for a corrected one. It moves on to the next estimate only if the admin marks the first as cancelled. | [The US Treasury](docs/EVIDENCE.md#the-rule-is-usually-a-sentence), for $2.19 trillion of inflation-protected bonds |
| `Label(l)` | The estimate named `l`, for example `Label(SECOND)`, once it is `Final` | `Pending`, or `Unavailable` if that release was cancelled | [Kalshi on US growth](docs/EVIDENCE.md#the-rule-is-usually-a-sentence), for 14.6 million contracts: the advance estimate |
| `AsOf(t)` | The latest estimate released at or before `t`, once every one of them is `Final` and a grace period has passed. One that is recorded even later still changes the answer, so store the first one you get. | `Pending` | [Kalshi's general terms](docs/EVIDENCE.md#market-terms-already-say-that-later-revisions-dont-count), for 98.8% of its trading: what stood when the contract ended |

<!-- END generated:policies -->

If the answer is `Unavailable`, or still `Pending` at the market's deadline, our market refunds every stake.

| Trust tier | What stands behind the value |
|---|---|
| `GovAnchored` | The document's SHA-256 equals the memo of an official Commerce posting. The posting is stored with the version and covered by the signatures, and anyone can repeat the check with `fp verify`. US growth and inflation are the only series that have it. |
| `AttestedOnly` | Only the attestors' signatures, because the agency posts no hash. US jobs figures, temperatures and hurricane pressures are attested-only, and the site and these documents say so next to each figure. A contract sees the tier in `vintages`; `resolve` returns the value without it. The [witness](#a-contract-that-doesnt-take-our-word) adds GitHub's signature to both tiers. |

### A contract that doesn't take our word

Three keys sign every number on our oracle, any two are enough, and one developer holds all three. So there is a second contract, [the witness](contracts/witness/src/lib.rs), and there our signatures aren't enough. It answers with a number only if GitHub has signed that our public code found the same number in the official document:

1. GitHub runs [one fixed version of the code](.github/workflows/witness.yml) on a machine of its own. The code downloads each document again and reads the number.
2. GitHub signs a token for that run. It names the exact version of the code, the account that ran it, and a hash of what the code found.
3. The witness checks GitHub's signature on chain, then the version, the account and the hash. It keeps what holds, and from then on it answers for those numbers.

<!-- BEGIN generated:witness -->

| Witness on testnet | Checks the figures of | Confirmed by GitHub so far | Newest |
|---|---|---|---|
| [`CCI4QP…CWLI`](https://stellar.expert/explorer/testnet/contract/CCI4QPPNMY7HBZU6BXBYPMIRVRJVDLNKCVTOFLZNGGDVC6C2R2MCCWLI) | the live oracle | **56** | [run 52936389625](https://github.com/bilgin-kocak/first-print/actions/runs/52936389625), 2026-12-31, in [`5d82348f07…`](https://stellar.expert/explorer/testnet/tx/5d82348f0719a69eca948777271aac4ae2e2f40195b6b30fcc5aa7c1a74ebe9a) |
| [`CDJSEV…KZXF`](https://stellar.expert/explorer/testnet/contract/CDJSEV7PQTAKJIHRKQJ4D6GD5A6QLWU3KXMHZGTPABGLMYIEDGOAKZXF) | [a copy of the oracle whose keys are public](https://bilgin-kocak.github.io/first-print/#keys) | **4** | [run 52936769090](https://github.com/bilgin-kocak/first-print/actions/runs/52936769090), 2026-12-31, in [`decd84c59f…`](https://stellar.expert/explorer/testnet/tx/decd84c59f47aa4d3b2ca5a3dabd14bbeeec5469b6f58cdc849705a7659df3a6) |

These runs are of our own account. No other account has confirmed the numbers yet. [Yours can](https://bilgin-kocak.github.io/first-print/#your-account): the site opens GitHub with a file of nine lines filled in, and once you commit it, GitHub reads every number again for you.

<!-- END generated:witness -->

**[Try to rob it](https://bilgin-kocak.github.io/first-print/#keys).** The second row is an oracle whose keys we have published. The site signs any temperature you like with them. A bet that asks that oracle pays you, and the same bet waits if it asks the witness.

The witness has the oracle's `resolve`, so a contract names its address instead of the oracle's and changes nothing else. You then trust GitHub, the code at that version and the websites it reads, instead of our keys. We can still hold a number back or cancel it, and then the contract that waits for it refunds. We can't change one. [What is left to trust](docs/TRUST_MODEL.md#the-witness) has the details.

### Use it in your contract

**Copy one file and make one call.** [`examples/first_print.rs`](examples/first_print.rs) goes into your contract's `src/` and needs nothing but the `soroban-sdk` you already use. We built the same small contract with the newest release of every major version since 22, and each build read the oracle ([`pnpm check:sdk`](.github/workflows/sdk.yml)).

This is how [the contract behind the bets on Paris](examples/aid/src/lib.rs), and behind our storm aid, decides about each part of the money:

<!-- BEGIN generated:integration -->

```rust
/// What the official figures say about a part by now. One version that reaches
/// the line is enough. The part goes back once none of them can any more.
fn decide(env: &Env, t: &Terms, part: &Part) -> Outcome {
    let oracle = FirstPrintClient::new(env, &t.oracle);
    let in_time = env.ledger().timestamp() < t.fallback_at;
    let mut outcome = Outcome::Returned;
    for on in part.on.iter() {
        match oracle.resolve(&t.series, &t.period, &on) {
            Resolution::Ready(value, ..) if reaches(t.cmp, value, part.threshold) => {
                return Outcome::Paid
            }
            Resolution::Pending if in_time => outcome = Outcome::Waiting,
            _ => {}
        }
    }
    outcome
}

/// Whether a figure reaches a part's line.
fn reaches(cmp: Cmp, value: i128, threshold: i128) -> bool {
    match cmp {
        Cmp::Gte => value >= threshold,
        Cmp::Lte => value <= threshold,
    }
}
```

<!-- END generated:integration -->

You can also ask from a terminal. This needs the Stellar CLI and nothing from this repo; `--send=no` only simulates the call:

<!-- BEGIN generated:ask -->

```bash
stellar contract invoke --network testnet --send=no \
  --id CBVSDUQG4T45LL46AL756NC4YGAOAWGSFBERFBLZ3JL2EF2F3HO4ADVR \
  --source-account GBBLB7QPLJVIL6XH2JS4VNQWRDJERJ264WPM6JRWAM6JWJJVUHHCJ4MK \
  -- resolve --series US_REAL_GDP_SAAR --period 20263 --policy '"FirstPrint"'
```

It answers `{"Ready":["34","ADV",1793277000]}` (3.4%). With `--policy '{"Label":"SECOND"}'` the same question answers `{"Ready":["43","SECOND",1795613400]}` (4.3%).

Its [witness](#a-contract-that-doesnt-take-our-word) takes the same call at `CCI4QPPNMY7HBZU6BXBYPMIRVRJVDLNKCVTOFLZNGGDVC6C2R2MCCWLI`, and answers with the figures that GitHub has confirmed.

The live oracle holds **58 versions** of 7 series. US growth and inflation have the government's hash behind them. Jobs figures, hurricane pressures and three cities' daily highs are attested-only. [Their names, periods and versions](docs/DEPLOYMENTS.md#what-the-live-oracle-can-be-asked).

<!-- END generated:ask -->

<!-- BEGIN generated:fees -->

In the last `pnpm demo` run, the network charged at most **0.27 XLM** to record a figure and **0.04 XLM** to settle a market on it ([every operation](docs/COSTS.md)). US growth and inflation are 24 records a year, about 6.5 XLM at those fees.

<!-- END generated:fees -->

- From JavaScript, [`examples/ask.mjs`](examples/ask.mjs) asks the witness with nothing but Stellar's SDK. Copy it and run it.
- [Five contracts that settle on it](docs/EXAMPLES.md), each with what it paid: storm aid, a GDP-linked note, cover against a revision, a swap on the revision, and another author's market.
- A contract that already reads SEP-40 prices, as Reflector's feeds give them, [needs no new code](docs/EXAMPLES.md#a-market-built-for-token-prices) if you can set its price source.
- Every function, error and event: [docs/INTERFACE.md](docs/INTERFACE.md).

### Read the code in this order

1. [`examples/aid/src/lib.rs`](examples/aid/src/lib.rs): a whole contract on top of the oracle.
2. [`contracts/oracle/src/lib.rs`](contracts/oracle/src/lib.rs): who may record what, who can dispute it, and how a policy is answered. [`contracts/market/src/lib.rs`](contracts/market/src/lib.rs) settles bets on those answers. [`contracts/witness/src/lib.rs`](contracts/witness/src/lib.rs) checks GitHub's signature.
3. [`crates/fp-types/src/lib.rs`](crates/fp-types/src/lib.rs): the policies, and the exact bytes that the attestors sign.
4. [`packages/core/src/extract.ts`](packages/core/src/extract.ts): from BEA's PDF to a figure, or to a refusal. [`apps/watcher/src/pipeline.ts`](apps/watcher/src/pipeline.ts) runs it from the posting to the oracle.
5. [`contracts/oracle/src/invariants.rs`](contracts/oracle/src/invariants.rs): random histories, checked against [a second model of the policies](crates/fp-testkit/src/model.rs).

GitHub runs more than 2,100 tests and the whole demo on a local network [on every change to the code](https://github.com/bilgin-kocak/first-print/actions/workflows/ci.yml). The tests reach every line of the contracts, and they noticed all 730 mistakes that [a tool](https://github.com/bilgin-kocak/first-print/actions/workflows/mutants.yml) put into them, one at a time. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) says which file holds which rule.

## Trust model, stated honestly

- **The government's hash authenticates the document**, not First Print. The oracle can't read mainnet, so it takes the attestors' word that a document matches the hash. If they signed a false match, `pnpm fp verify` would show it to anyone.
- **Extraction is open source and deterministic.** `pnpm verify:fixtures` reruns it offline on every committed PDF. `pnpm fp verify <commerce-tx>` reruns it against mainnet, BEA and the oracle.
- **In this version the author runs every attestor key and the admin key.** The admin rules on disputes. They are testnet keys.
- **A contract doesn't have to rely on those keys.** It can ask [the witness](#a-contract-that-doesnt-take-our-word), which passes on only what GitHub has confirmed. Then the keys can delay or cancel a number, and can't change one.
- **Weather, jobs and storm data are attested-only.** None of the agencies behind them posts a hash.
- **None of our contracts can be upgraded**, and only the oracle has an admin.
- **Next:** independent attestors, a council instead of one admin for disputes, and zkTLS proofs for agencies that don't post hashes.

Every check the contract makes, and what each party can and can't do: [docs/TRUST_MODEL.md](docs/TRUST_MODEL.md).

## Quickstart

You need Node ≥ 22.13 with pnpm 10.28, Rust through rustup and the Stellar CLI 30.0.1. [AGENTS.md](AGENTS.md#prerequisites) has the install lines and the expected output of every command.

```bash
pnpm install
```

```bash
pnpm demo
```

`pnpm demo` needs no keys and takes about eight minutes. It builds the contracts, deploys them to testnet with fresh keys, and plays the whole story: aid after two hurricanes, markets, notes and a swap that settle on different estimates, cover that a revision triggers, a cancelled release, another author's market, four attempts to cheat that end as failed transactions, and a challenge that ends in refunds. It finishes with a table of explorer links.

- **Without a network:** `pnpm test` runs the tests, and `pnpm verify:fixtures` hashes and extracts every committed document.
- **Without trusting us:** `pnpm fp verify 2026-10-29` compares BEA's report with the government's hash and our live oracle, and needs no keys.
- **With Docker instead of testnet:** `pnpm demo:local`.
- **The site:** `pnpm web` runs it locally. The live copy at https://bilgin-kocak.github.io/first-print/ is built from `main`.

| [Try to cheat the live contracts](https://bilgin-kocak.github.io/first-print/more.html#attack) | [Check a version in your browser](https://bilgin-kocak.github.io/first-print/#timeline) |
|---|---|
| [![Six attempts to cheat the live contracts, each refused with the contract's own error](docs/screenshots/attack.png)](https://bilgin-kocak.github.io/first-print/more.html#attack) | [![Growth in Q3 2026: 3.4% in the first print and 4.3% in the second estimate, each version with the pattern of its hash](docs/screenshots/timeline.png)](https://bilgin-kocak.github.io/first-print/#timeline) |

## Deployed contracts and transactions

<!-- BEGIN generated:contracts -->

| Contract on testnet | ID | Deployed in |
|---|---|---|
| **Live oracle** | [`CBVSDUQG4T45LL46AL756NC4YGAOAWGSFBERFBLZ3JL2EF2F3HO4ADVR`](https://stellar.expert/explorer/testnet/contract/CBVSDUQG4T45LL46AL756NC4YGAOAWGSFBERFBLZ3JL2EF2F3HO4ADVR) | [`3352c9f723…`](https://stellar.expert/explorer/testnet/tx/3352c9f723699f3a8b03cf10666ddfeb5934400cf957af9dbfd67fe14e925741) |
| **Live witness**, which asks GitHub | [`CCI4QPPNMY7HBZU6BXBYPMIRVRJVDLNKCVTOFLZNGGDVC6C2R2MCCWLI`](https://stellar.expert/explorer/testnet/contract/CCI4QPPNMY7HBZU6BXBYPMIRVRJVDLNKCVTOFLZNGGDVC6C2R2MCCWLI) | [`8af23364be…`](https://stellar.expert/explorer/testnet/tx/8af23364be5950506560229196e2c525d490b660e92a22f453f5625f190320a9) |
| **Live bets on Paris and storm aid** | [`CC2N4DOTTH4DMHP2T3YZLSHE7ULTYAQFPV4K72YI2QZBITJG6H3QLTVE`](https://stellar.expert/explorer/testnet/contract/CC2N4DOTTH4DMHP2T3YZLSHE7ULTYAQFPV4K72YI2QZBITJG6H3QLTVE) | [`47f73d8886…`](https://stellar.expert/explorer/testnet/tx/47f73d88866125ac8e4bc2117dfa86aa5681ffe5c2a74b423f9959c2f983d1d0) |
| **Live market** | [`CCAFCSVTCRRP2BHLTX4AEBB664NMVH7TPFBGLY2VQYJCAARCJOWYGHRV`](https://stellar.expert/explorer/testnet/contract/CCAFCSVTCRRP2BHLTX4AEBB664NMVH7TPFBGLY2VQYJCAARCJOWYGHRV) | [`01b284881d…`](https://stellar.expert/explorer/testnet/tx/01b284881d7d0dc861c82372d1f81ea2d6fa5e2022bbb77b44ca48212b2bde63) |
| **Live price feed** (SEP-40) | [`CDV2WADHD7PJABWUYY7R4DO2EIC7D5IZITLKCWFRM4TNQEPPNESI6OQZ`](https://stellar.expert/explorer/testnet/contract/CDV2WADHD7PJABWUYY7R4DO2EIC7D5IZITLKCWFRM4TNQEPPNESI6OQZ) | [`f4f5c117ca…`](https://stellar.expert/explorer/testnet/tx/f4f5c117ca9be4757ac53927b7048b3a6edd62778885e98e7db463d21891a151) |
| **Live revision cover** | [`CA42G2K5ZAH745VJDZTUMGX5NASWQWHZ72WU747ASTA7Z5IVHQQGNRAU`](https://stellar.expert/explorer/testnet/contract/CA42G2K5ZAH745VJDZTUMGX5NASWQWHZ72WU747ASTA7Z5IVHQQGNRAU) | [`147b4270d2…`](https://stellar.expert/explorer/testnet/tx/147b4270d2bccb3cc7584dc6c731a3783cc54c517f8cb3cb793e70c998491f1d) |
| Oracle whose keys are public | [`CCNS3RYDSBADKGQA4KE43YIAT6E52DBWD6PK5GDDPHJ7HBEJMGTXNUDV`](https://stellar.expert/explorer/testnet/contract/CCNS3RYDSBADKGQA4KE43YIAT6E52DBWD6PK5GDDPHJ7HBEJMGTXNUDV) | [`a48122fb46…`](https://stellar.expert/explorer/testnet/tx/a48122fb465fa26e802ba64148aff021f5de11c7584573d641ea1c64ebb3bef6) |
| Witness of that oracle | [`CDJSEV7PQTAKJIHRKQJ4D6GD5A6QLWU3KXMHZGTPABGLMYIEDGOAKZXF`](https://stellar.expert/explorer/testnet/contract/CDJSEV7PQTAKJIHRKQJ4D6GD5A6QLWU3KXMHZGTPABGLMYIEDGOAKZXF) | [`3f0a38ec02…`](https://stellar.expert/explorer/testnet/tx/3f0a38ec026ae3f9e473cf23ad075729d940f8171cf6bf3a282e2d7ad038e2ee) |
| Oracle of the last `pnpm demo` run | [`CAOLCJZTFIO6J5724AWLTQGSRWY5L6LKCUE5PGP3DQEVDCPPDAQURPZA`](https://stellar.expert/explorer/testnet/contract/CAOLCJZTFIO6J5724AWLTQGSRWY5L6LKCUE5PGP3DQEVDCPPDAQURPZA) | [`69700cecc1…`](https://stellar.expert/explorer/testnet/tx/69700cecc119a0a624158fbd7625fda53c8d9f32671b3d4c1c70d5f3d8fb1f16) |
| Market of that run | [`CD5A6OOFQRHEXO2CYYD6G4A2ZGSGRXATJCAKLW7CMKNCQCKP7ENNQ5DC`](https://stellar.expert/explorer/testnet/contract/CD5A6OOFQRHEXO2CYYD6G4A2ZGSGRXATJCAKLW7CMKNCQCKP7ENNQ5DC) | [`ca9c42ece0…`](https://stellar.expert/explorer/testnet/tx/ca9c42ece006bbe443507841cf07b504f37e6b341613b1be7bb6a815918b3b6a) |

<!-- END generated:contracts -->

[docs/DEPLOYMENTS.md](docs/DEPLOYMENTS.md) has the other contracts, every step of the demo run, every version and market, all 16 BEA documents with their Commerce postings, the wasm hashes and the costs. We opened and funded everything below ourselves:

<!-- BEGIN generated:settled -->

| Also settled in the last `pnpm demo` run | On which version | Outcome | Transaction |
|---|---|---|---|
| Market: Was Q2 2026 real GDP growth at least 1.0% in the advance estimate? | `Label(ADV)` | **VOID**, everyone refunded: nobody is paid on a disputed value | [`4e1d7b30b3…`](https://stellar.expert/explorer/testnet/tx/4e1d7b30b307770d26e9f374b406f5828440c27426ed05f1f6bf9fd647dfe52b) |
| Market: Was Q3 2025 real GDP growth above 4.0%? (advance estimate) | `Label(ADV)` | **VOID**, everyone refunded: the number it named will never exist | [`90eaeb07e9…`](https://stellar.expert/explorer/testnet/tx/90eaeb07e91625c3a81fee3aeb1df44e27c0d75d59fc3424d48df5c9c031c8e1) |
| Market: Was Q3 2025 real GDP growth above 4.0%? (first print) | `FirstPrint` | **YES** on INITIAL 4.3% | [`4d85c106f2…`](https://stellar.expert/explorer/testnet/tx/4d85c106f25b9cd0d0106619f281681dcd6401564f08d13efd649868e6894d08) |
| GDP-linked note on 1000 XLM | `FirstPrint` | **44 XLM** on ADV 3.4% | [`4ba88db7f0…`](https://stellar.expert/explorer/testnet/tx/4ba88db7f0f05d17bb6de49e1877981a879dedfe2c66a83d1c9b6d9c047a09a1) |
| GDP-linked note on 1000 XLM | `Label(SECOND)` | **53 XLM** on SECOND 4.3% | [`1c1f80a2eb…`](https://stellar.expert/explorer/testnet/tx/1c1f80a2ebfca02566b53a0a8e1db142c0fe625ecaff5b02169c5d50dabb0765) |
| Swap on the revision between the two notes | `FirstPrint`, `Label(SECOND)` | **9 XLM** on ADV 3.4% and SECOND 4.3% | [`d35d5193bc…`](https://stellar.expert/explorer/testnet/tx/d35d5193bcb870a18f02ad319eefaec7f2cff183d221e722fd8f92b28307f9bb) |
| Cover on the answer to: Did the US add more than 100,000 jobs in June 2025? (attested-only figures) | `FirstPrint`, `Label(REV1)`, `Label(REV2)` | **The answer changed**: the cover cost 33 XLM and paid **100 XLM** | [`cb58ce7566…`](https://stellar.expert/explorer/testnet/tx/cb58ce756656b2a82790b57303873902bf7640195e17e9fcc16f7bbf7dc70ecb) |
| Our copy of [Stellar Hedge](docs/EXAMPLES.md#a-market-built-for-token-prices), another author's market, its code unchanged | `20263_FIRST_PRINT` | **NO** on 3.4 | [`1a8ae6cafa…`](https://stellar.expert/explorer/testnet/tx/1a8ae6cafad14a919e6e4117c2a3569bd0ab70be87ab56d705ba673841b2f9ba) |
| Our copy of [Stellar Hedge](docs/EXAMPLES.md#a-market-built-for-token-prices), another author's market, its code unchanged | `20263_SECOND` | **YES** on 4.3 | [`57ba264c4c…`](https://stellar.expert/explorer/testnet/tx/57ba264c4c872915a49d996853a379906dd678cbfc6ea0d60c0e77acefe5b887) |

That run was on 2026-12-31 05:43 UTC, with 97 transactions.

<!-- END generated:settled -->

### What was refused

The same run tried to cheat, and the network ran each of these calls for real:

<!-- BEGIN generated:refused -->

| Tried in that run | The contract's answer | Failed transaction |
|---|---|---|
| Re-propose Q3 ADV as 4.1%, signed by all three attestors | `LabelExists` | [`9628109888…`](https://stellar.expert/explorer/testnet/tx/962810988834e2156b9e23c4900cc1a95eb5d2b3b5ed5e6a58179813e03b31cd) |
| Propose Q2 2026 SECOND with 1 of 3 signatures (threshold 2) | `ThresholdNotMet` | [`2642d1efd7…`](https://stellar.expert/explorer/testnet/tx/2642d1efd7d8f48f623de2262fdb286312d423d07b14b834597eec013c216efe) |
| Bet 50 XLM on NO in market #0, now that the first print is out | `BettingClosed` | [`c26bd6def2…`](https://stellar.expert/explorer/testnet/tx/c26bd6def284e6559018fd83a1cfc2aae2281f3e5b81931a4fcef887dde35689) |
| The admin tries to void the first print of Q3 2026 | `NotDisputed` | [`3214f031d7…`](https://stellar.expert/explorer/testnet/tx/3214f031d70d588223290876c7883a1d7c6d983fc6ddc9b72539e014d3f21cec) |

<!-- END generated:refused -->

### Open right now

Two markets a day on New York's next high, and four on the next US jobs and growth figures: [anyone can bet](https://bilgin-kocak.github.io/first-print/#bets) test money from a browser until each closes, always before its number is out. Hourly jobs record the figures and settle the markets. [What each has paid](docs/DEPLOYMENTS.md#live-deployment-testnet).

Our first live market waited for the government's hash of BEA's report of Dec 23, 2026. Commerce hadn't posted it by the deadline on Dec 28, so the market [refunded every stake](docs/LIVE_CAPTURE.md).

### Check that the live oracle runs this code

On every contract change, [a GitHub workflow](.github/workflows/attest.yml) builds the contracts from source and has GitHub sign the hash of each wasm, together with the commit it came from. That leads from the live oracle back to this repo. It takes the Stellar CLI and a signed-in [GitHub CLI](https://cli.github.com):

<!-- BEGIN generated:code -->

```bash
stellar contract fetch --network testnet --id CBVSDUQG4T45LL46AL756NC4YGAOAWGSFBERFBLZ3JL2EF2F3HO4ADVR --out-file oracle.wasm
```

```bash
gh attestation verify oracle.wasm --repo bilgin-kocak/first-print
```

The live oracle's code is `fcd34d7c078b34d9b54b56dd766e1d5b06fce1400808957fda4db4e14470bf55`, and the second command prints `✓ Verification succeeded!` for it.

<!-- END generated:code -->

Our other contracts can be checked the same way. To rebuild them yourself, run `pnpm build:contracts`, then `pnpm check:wasm`.

## What's real and what's simplified

**Real:** Commerce's postings on mainnet, BEA's documents, the reports and records of the weather and the storms, the hash matches and the extracted values, what Polymarket and Kalshi paid, GitHub's signatures, the contracts on testnet, and every settlement and payout above. Stellar Hedge's contracts are byte for byte the ones its author published.

**Simplified:**
- One operator holds all attestor keys and the admin key. The witness doesn't count their signatures, but it too waits for them to record a number.
- The money is testnet XLM and testnet USDC.
- No outside project uses First Print yet. We deployed and funded our own copy of Stellar Hedge, and [Fermata](#who-its-for) is the author's own.
- The bets on Paris, the storm aid and the demo markets are replays on figures that are already out. The live markets aren't: betting on each closes before its figure is published.
- The demo's challenge window is 30 s and the live oracle's is 1 h. A production deployment would use 24 h.

## Who it's for

- **Storm cover and disaster aid.** Whoever pays by a measured number has to choose between fast and final. The US [insures its farmers against hurricanes](docs/EVIDENCE.md#a-storm-is-measured-twice) on the first number, pays more if a later one adds a county, and never takes a payment back. [One contract](docs/EXAMPLES.md#storm-aid-in-parts) does the same here.
- **Prediction markets** on official numbers, which [already write down](docs/EVIDENCE.md#the-rule-is-usually-a-sentence) which version counts. [Another author's market](docs/EXAMPLES.md#a-market-built-for-token-prices) settled on our price feed without a change to its code. Someone who needs the final number can buy [cover](docs/EXAMPLES.md#cover-against-a-revision) against a revision.
- **Notes and swaps linked to growth or inflation.** Two [notes](docs/EXAMPLES.md#a-gdp-linked-note) with the same terms paid 44 and 53 XLM, one on each estimate, and a [swap](docs/EXAMPLES.md#a-swap-on-the-revision) paid the 9 XLM between them.
- **Tokenized funds** that need a trail from an agency's document to the value on chain.

The first other project to build on it is the author's own. [Fermata](https://github.com/bilgin-kocak/fermata-stellar) holds an AI agent's payment until there is proof of delivery, and [its new contract](https://github.com/bilgin-kocak/fermata-stellar/tree/main/contracts/figure) asks First Print whether a figure that the agent bought is right. In a test on testnet, the question was the second estimate of Q3 2026. The answer 4.3% [paid the vendor](https://stellar.expert/explorer/testnet/tx/d3316a6c42367df10419456e07d0d65244cf0dc4870ad89fa9009fcdc7cb1d3e), and the outdated 3.4% [refunded the agent](https://stellar.expert/explorer/testnet/tx/c0c6781dc1e83f79cd5a1de94cd6b3d0e1a1842bf1b988738e8c5f95f4a2c3f5).

**Who would pay for it.** Reading the oracle is free. Independent attestors will be the real cost, because each of them has to fetch, check and sign every document. The programs and platforms that settle on a series could share that cost. Nobody pays for First Print today.

## Limitations and roadmap

- **No outside audit.** The contracts have tests, property tests and a fuzz target, but nobody else has reviewed them. [SECURITY.md](SECURITY.md) says what would count as a hole and how to report one.
- **BEA's PDF is ending.** BEA says this release will be [posted in HTML only from January 2027](https://www.bea.gov/data/gdp/gross-domestic-product), and we found no statement of what Commerce will hash then. A second extractor already reads BEA's web page, and it agrees with the PDF on all 16 releases. But the memo stays the gate: until a document hashes to it, nothing is attested, and markets that wait for that estimate refund.
- **Postings lag releases, or don't come.** Commerce's 15 hashes so far came between half an hour and more than a day after the release. The one for BEA's report of Dec 23, 2026 was still missing eight days later.
- **Smaller limits**, such as annual updates and renamed releases, are in [docs/TRUST_MODEL.md](docs/TRUST_MODEL.md#limits-worth-knowing).

**Roadmap:** independent attestors with staking, a dispute council, zkTLS proofs for agencies that don't post hashes, more series, and mainnet.

## How this was built

The code was written from Dec 20, 2026 for Stellar Hacks: Full Orbit, with an AI coding assistant (Claude Code), working from [docs/SPEC.md](docs/SPEC.md) and [docs/PLAN.md](docs/PLAN.md). The git history is the record. The voice in the demo video is synthetic. Third-party libraries: `soroban-sdk`, with `proptest`, `ed25519-dalek`, `sha2` and `libfuzzer-sys` for the Rust tests; `@stellar/stellar-sdk`, `pdfjs-dist`, `@noble/hashes`, `@noble/curves`, `commander`, React and Vite in TypeScript, tested with Vitest and Testing Library.

## License

[Apache-2.0](LICENSE). The BEA documents in `fixtures/bea/` and `fixtures/bea-html/` are US government works.
