<img src="docs/brand/logo.svg" alt="First Print logo" width="96" align="right">

# First Print

[![Tests and checks on every change](https://github.com/bilgin-kocak/first-print/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/bilgin-kocak/first-print/actions/workflows/ci.yml)

**Official numbers get revised. First Print lets a Stellar contract choose, before any money moves, which version it will pay on.**

It runs on Stellar testnet. In this version one developer holds every key, and all settlements shown here are our own demo ([what's real and what's simplified](#whats-real-and-whats-simplified)).

> *When reality gets revised, which version should your smart contract believe?*

[![How hot was it in Houston on July 4, 2026? The morning report said 99°F, and Kalshi paid 99° to 100°. The record today says 95°F, which would pay 95° to 96°](docs/screenshots/hero.png)](https://bilgin-kocak.github.io/first-print/)

**[Watch the 90-second demo](https://youtu.be/Be2tVrXFwQE)** ([every scene, and where to check it](docs/DEMO.md)), or try it yourself:

**[Bet on tomorrow's high in New York](https://bilgin-kocak.github.io/first-print/#weather)** · **[Ask the live oracle](https://bilgin-kocak.github.io/first-print/#try)** · **[Buy cover against a revision](https://bilgin-kocak.github.io/first-print/#cover-next)** · **[Try to cheat it](https://bilgin-kocak.github.io/first-print/#attack)** · **[Use it in your contract](#use-it-in-your-contract)**

The first four run against the live contracts from your browser, and you need no wallet.

- **The oracle** keeps every version of an official figure as a record of its own and never overwrites one. For US growth and inflation, each record carries the hash that the US Department of Commerce itself posted on Stellar mainnet. The weather, jobs figures and storms are attested-only.
- **A contract** names its version when it is created: the *first print* (the first figure the agency publishes), a *named estimate* such as the second, or the value *as of a date*.
- **Our demo has settled** markets, two GDP-linked notes, a swap on the revision between them, cover that paid out when a jobs figure was revised (jobs data is attested-only), and our own copy of a market that another author wrote for token prices. [Every transaction](#deployed-contracts-and-transactions) is linked.
- **You can check it yourself.** `pnpm fp verify 2026-11-25` compares BEA's report with the government's hash and our live oracle, and needs no keys. GitHub runs more than 1,500 tests and the whole demo on a local network [on every change to the code](https://github.com/bilgin-kocak/first-print/actions/workflows/ci.yml). The tests reach every line of the contracts, and they noticed all 534 mistakes that [a tool](https://github.com/bilgin-kocak/first-print/actions/workflows/mutants.yml) put into them, one at a time.

## The problem

<!-- BEGIN generated:bettors -->

**People who bet on the weather meet this every day.** From 2026-12-01 to 2026-12-25, **$34.7 million** was traded on Polymarket on 1,935 questions about one day's temperature, and Polymarket pays out on chain. On Kalshi, weather markets have traded 1.5 billion contracts. The number they pay on isn't final when it comes out. In 20 US cities, the high in the next morning's report differed from the evening's on **975 of 14,254 days**, or 6.8%.

The record can change later still. For Jul 4, 2026, Houston's report said 99°F, and Kalshi paid “99° to 100°”, as its rules say. The record now says 95°F ([the reports, and every such day](docs/EVIDENCE.md#bets-on-the-weather)).

On First Print the version is part of the bet. Until 2027-01-31, two markets open every day on New York's next high, one on the evening's report and one on the next morning's: **[bet on tomorrow's](https://bilgin-kocak.github.io/first-print/#weather)**. The weather service posts no hash of its reports, so these figures are attested-only.

<!-- END generated:bettors -->

**US growth shows it best, because the government itself stands behind both numbers.** Two contracts asked the same question. One paid NO, the other paid YES, and both were right. The US Bureau of Economic Analysis (BEA) normally estimates each quarter's growth three times. For Q3 2026 its first two estimates fall on opposite sides of 4.0%:

<!-- BEGIN generated:problem -->

| Q3 2026 estimate | Released by BEA | Real GDP growth | SHA-256 of BEA's PDF = Commerce's memo | “Above 4.0%?” on testnet |
|---|---|---|---|---|
| Advance | 2026-10-29 12:30 UTC | **3.4%** | ✅ [`43eb3ff0c3…`](https://stellar.expert/explorer/public/tx/43eb3ff0c30c09630cb2a9eae95c25bfb56ed52eb32d43ba8842404a7da354a3) on Stellar mainnet | **NO**, settled in [`b254bad72b…`](https://stellar.expert/explorer/testnet/tx/b254bad72b820ec0cca83c4c2d179a69db043bce1d66ae91f80f46995d07399d) |
| Second | 2026-11-25 13:30 UTC | **4.3%** | ✅ [`1380dc13b6…`](https://stellar.expert/explorer/public/tx/1380dc13b6042fd7249a8e86ba6b67dfae1adcc7ceaea9d930fd7c5a9844c7f3) on Stellar mainnet | **YES**, settled in [`583d7cd7b3…`](https://stellar.expert/explorer/testnet/tx/583d7cd7b39ae9ac857e0e581275481d28670f2578449e62b40e1884af0c9a0c) |

<!-- END generated:problem -->

A contract that asks "what was Q3 growth?" without saying *which* estimate can pay either side, depending on the day it settles.

<!-- BEGIN generated:coupons -->

The same choice sets what a bond pays. On testnet, two GDP-linked notes with the same terms paid [44 XLM](https://stellar.expert/explorer/testnet/tx/4ba88db7f0f05d17bb6de49e1877981a879dedfe2c66a83d1c9b6d9c047a09a1) on the first print and [53 XLM](https://stellar.expert/explorer/testnet/tx/1c1f80a2ebfca02566b53a0a8e1db142c0fe625ecaff5b02169c5d50dabb0765) on the second estimate, and a [swap on the revision](docs/EXAMPLES.md#a-swap-on-the-revision) paid the [9 XLM](https://stellar.expert/explorer/testnet/tx/d35d5193bcb870a18f02ad319eefaec7f2cff183d221e722fd8f92b28307f9bb) between them: **44 + 9 = 53**.

<!-- END generated:coupons -->

<!-- BEGIN generated:often -->

We compared every question that Kalshi has settled on US jobs and growth with the next two official estimates of the same number. After **30 of 44 jobs reports** and **11 of 22 quarters**, a later estimate changed an answer that had already been paid. Counted by question, that is 74 of 601, or 12% ([every question and figure](docs/EVIDENCE.md#a-revision-often-changes-an-answer-that-was-already-paid)). Close calls change most: where the first jobs figure was within 25,000 of the line, 27 of 54 answers did.

That gap can be covered. [A contract](docs/EXAMPLES.md#cover-against-a-revision) takes a price now and pays in full if a later figure changes the answer. It has to compare several versions of one number, which a feed of the latest value can't give it. Cover on [“Did the US add jobs in November 2026?”](https://bilgin-kocak.github.io/first-print/#cover-next) is on sale on testnet until 2027-01-08 13:29 UTC, a minute before the first revision. The first figure, -6K, says NO, and the contract pays if a later one says YES. No agency posts a hash of jobs figures, so they are attested-only.

<!-- END generated:often -->

[![Cover on “Did the US add jobs in November 2026?”: the first figure was -6K, so Kalshi paid NO. 50 XLM buys 100 XLM of cover, because 27 of 54 answers this close changed](docs/screenshots/cover-open.png)](https://bilgin-kocak.github.io/first-print/#cover-next)

It isn't only GDP, and it isn't only prediction markets. In each of these cases there were two figures to pay on, and two outcomes:

<!-- BEGIN generated:cases -->

| Who pays on an official number | One figure | The other figure | On First Print |
|---|---|---|---|
| **Pensions and savings bonds.** In 2000 the US [found an error](docs/EVIDENCE.md#in-2000-one-correction-had-two-answers) in the price index that both follow. | As first published: the **bonds** stayed on it, because their rules said so | Corrected: about **50 million people** were paid the difference, after an act of Congress | The bonds' rule is one parameter. A swap pays the difference between two versions by itself. |
| **Prediction markets.** [Kalshi asked](docs/EVIDENCE.md#in-2025-a-market-settled-before-its-number-existed): “Will real GDP increase by more than 4.0% in Q3 2025?” BEA cancelled the estimate that its rule named. The market settled anyway, on the 3.8% of Q2 2025. | 3.8%: settled **NO** | 4.3%, a month later: would be **YES** | A market on the cancelled estimate refunds everyone. One on the first figure BEA published pays YES. |
| **Contracts that follow an index.** [Ampleforth's token](docs/EVIDENCE.md#in-2023-a-revision-threw-off-a-live-contract) on Ethereum follows a dollar target. BEA revised its price index and moved the base year, and the contract kept the old base. | $1.104: **wrong** for 11 days | $1.166, after a token vote | A contract that asks for both months as of one date gets two figures on one scale. |
| **Storm insurance.** What did [Mexico's $100 million bond](docs/EVIDENCE.md#the-bond-that-waited) pay after Hurricane Patricia? Its terms named the final report. | 920 mb that evening: would be **$100 million** | 932 mb in the final report: **$50 million** paid | A contract that names the final report waits for it, as the bond did. |
| **Bonds linked to growth or inflation.** [Did Argentina owe](docs/EVIDENCE.md#it-has-already-been-to-court) its bondholders for 2013? Growth was 2.93%. The target was written in old prices, and one clause could be read two ways. | Target 3.22%: **nothing** owed | Target 1.26%: about **€1.33 billion** owed, two courts said | The series, the quarter and the version are fixed when the note is issued. |

None of them used First Print. The same choice stands in the terms of $2.19 trillion of US inflation-protected bonds, and in the terms behind [**98.8% of everything traded on Kalshi**](docs/EVIDENCE.md#market-terms-already-say-that-later-revisions-dont-count), 268.5 billion contracts on sports, crypto prices, elections, the weather and more. On Polymarket, which pays out on chain, 140 of the 600 largest events of the past year have it in their rules, with **$3.8 billion** traded. Today that choice is [a sentence](docs/EVIDENCE.md#the-rule-is-usually-a-sentence) that people apply. A contract that settles by itself can't read a sentence. First Print makes the version a contract parameter, and the oracle enforces it.

<!-- END generated:cases -->

## Why Stellar

<!-- BEGIN generated:stellar -->

Of Commerce's first posting, the Stellar Development Foundation [wrote](https://stellar.org/blog/foundation-news/department-of-commerce-posts-gdp-data-on-stellar): “Having this data onchain also makes real-world data available for DeFi.” Among the uses it quoted are “real-time prediction markets for macroeconomic developments” and “tokenized government bonds”. Government debt is there already: when Q3 2026 closed, [Blockworks counted](https://blockworks.com/api/investor-report/stellar-token-holder-report-q3-2026/pdf) tokens for **$1.12 billion** of US Treasury debt and **$319 million** of other governments' debt. A bond that pays by growth or inflation, like a market on either, has to say which version of the figure counts.

People build for this on Stellar already. On GitHub, **43 accounts have a repository for crop or weather insurance or for disaster aid there**, and **62 for a prediction market** ([how we counted](docs/EVIDENCE.md#who-builds-markets-on-stellar-and-what-chainlinks-feeds-give-them)). When Chainlink's feeds came to Stellar in October 2026, the foundation [named prediction markets](https://stellar.org/blog/foundation-news/chainlink-is-now-live-on-stellar-unleashing-a-new-wave-of-defi-innovation) among the uses. [Its guide](https://stellar.org/blog/developers/ways-to-read-chainlink-prices-on-stellar-data-feeds-and-data-streams) lists feeds for “nine assets at the time of writing, all priced against USD”. None of those prices can settle a market on growth, inflation or jobs.

<!-- END generated:stellar -->

- **The government's hashes are already here.** Since August 2025 the Commerce Department ([`GAZT5K…XWTY2`](https://stellar.expert/explorer/public/account/GAZT5K7U6TA6EDYLRDULSTMXMLJQP3WN77MCC2Y6FZUTFWKSOYSXWTY2)) has posted the SHA-256 of BEA's GDP releases on Stellar mainnet, as `MEMO_HASH` payments to itself. They are buried under spam payments from other accounts.
- **A hash alone can't settle anything.** A Soroban contract can't read a payment's memo, and the memo is a fingerprint, not a figure. First Print supplies the missing step: it filters out the spam, matches each memo to BEA's document, and stores the figure where a contract can read it.
- **A price feed answers another question.** Chainlink and Pyth distribute the latest values on some chains. A feed of the latest value [doesn't say which estimate it holds](docs/EVIDENCE.md#a-feed-gives-the-latest-number-not-the-estimate). First Print adds settlement policies that name the version, evidence tied to the government's own postings, and challenges: a value disputed in time is frozen, and a market on it refunds everyone unless the dispute is settled in the value's favour before the market's deadline.
- **Soroban fits the job.** The oracle checks the attestors' Ed25519 signatures on chain and keeps every version in persistent storage. A contract reads it with one call.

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
  F --> M["Market: resolve(series, period, policy)<br/>then value vs threshold"]
```

1. The **watcher** keeps only official postings: payments from the Commerce account to itself with a hash memo.
2. It downloads BEA's PDF, checks that its SHA-256 equals the memo, and extracts the estimate, the release time and two figures: real GDP growth and the change in PCE prices, a US measure of inflation. If anything is missing, unknown or ambiguous, it refuses.
3. The **attestors** sign a claim that binds the network, the oracle, the figure, its version, the document's hash and the posting. Anyone may submit it.
4. The **oracle** stores the version as `Proposed`, and it reads as `Final` once the challenge window has passed. Until then anyone can dispute it, and the admin keeps it or voids it. No call changes a stored value or deletes a record: a revision is always a new version.
5. A **market**, a note or any other contract asks the oracle for the version it named.

Which file holds which rule is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), and every function, error and event of the contracts in [docs/INTERFACE.md](docs/INTERFACE.md).

<!-- BEGIN generated:policies -->

| Policy | Answers with | Until then | Who writes this rule by hand today |
|---|---|---|---|
| `FirstPrint` | The first estimate that wasn't cancelled, once it is `Final` | `Pending`. If a dispute voids the first print, the answer waits for a corrected one. It never moves on to the second estimate. | [The US Treasury](docs/EVIDENCE.md#the-rule-is-usually-a-sentence), for $2.19 trillion of inflation-protected bonds |
| `Label(l)` | The estimate named `l`, for example `Label(SECOND)`, once it is `Final` | `Pending`, or `Unavailable` if that release was cancelled | [Kalshi on US growth](docs/EVIDENCE.md#the-rule-is-usually-a-sentence), for 14.6 million contracts: the advance estimate |
| `AsOf(t)` | The latest estimate released at or before `t`, once every one of them is `Final` and a grace period has passed. One that is recorded even later still changes the answer, so store the first one you get. | `Pending` | [Kalshi's general terms](docs/EVIDENCE.md#market-terms-already-say-that-later-revisions-dont-count), for 98.8% of its trading: what stood when the contract ended |

<!-- END generated:policies -->

A market pays on `value > threshold` (or ≥, <, ≤). It **refunds every stake** if the answer is `Unavailable`, if it is still `Pending` at the market's deadline, or if nobody bet on the winning side.

| Trust tier | What stands behind the value |
|---|---|
| `GovAnchored` | The document's SHA-256 equals the memo of an official Commerce posting. The posting is stored with the version and covered by the signatures, and anyone can repeat the check with `fp verify`. |
| `AttestedOnly` | Only the attestors' signatures, because the agency posts no hash. US jobs figures, temperatures and hurricane pressures are attested-only. The site and these documents say so next to each figure. A contract sees the tier in `vintages`; `resolve` returns the value without it. |

### Use it in your contract

**Copy one file and make one call.** [`examples/first_print.rs`](examples/first_print.rs) goes into your contract's `src/` and needs nothing but the `soroban-sdk` you already use. We built the same small contract with the newest release of every major version since 22, and each build read the oracle ([`pnpm check:sdk`](.github/workflows/sdk.yml)).

This is how a contract that sends [storm aid in parts](docs/EXAMPLES.md#storm-aid-in-parts) decides about each part ([full contract](examples/aid/src/lib.rs)):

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

This is what the live oracle can be asked:

<!-- BEGIN generated:series -->

| Series | What it is, and how to read a value | Period | Estimates, in order | On record | Behind each figure |
|---|---|---|---|---|---|
| `US_REAL_GDP_SAAR` | US real GDP, percent change at a seasonally adjusted annual rate (BEA). `34` is 3.4% | `20263` is Q3 2026 | `ADV`, `SECOND`, `THIRD` | Q4 2025 to Q3 2026 | BEA's report, whose hash Commerce posted |
| `US_PCE_PRICES_SAAR` | US consumer prices (PCE price index), percent change at a seasonally adjusted annual rate (BEA). `21` is 2.1% | `20263` is Q3 2026 | `ADV`, `SECOND`, `THIRD` | Q4 2025 to Q3 2026 | BEA's report, whose hash Commerce posted |
| `US_PAYEMS_CHG` | US total nonfarm payroll change, thousands (BLS). `-6` is -6K | `202611` is Nov 2026 | `FIRST`, `REV1`, `REV2`, `BENCH` | Jun 2025, Nov 2026 | BLS figures from the St. Louis Fed's archive. **Attested-only** |
| `NHC_LANDFALL_MB` | Central pressure of a hurricane at landfall, millibars (US National Hurricane Center). `892` is 892 mb | `2025113` is AL132025, Hurricane Melissa | `UPDATE`, `REPORT` | Hurricane Patricia, Hurricane Melissa | The hurricane center's bulletin and final report. **Attested-only** |
| `HOU_HIGH_TEMP_F` | Highest temperature of the day at Hobby Airport, Houston, °F (US National Weather Service). `98` is 98°F | `20260704` is Jul 4, 2026 | `EVENING`, `MORNING`, `CORRECTED` | Jul 4, 2026 | The weather service's reports. **Attested-only** |
| `NYC_HIGH_TEMP_F` | Highest temperature of the day in Central Park, New York, °F (US National Weather Service). `44` is 44°F | `20261230` is Dec 30, 2026 | `EVENING`, `MORNING`, `CORRECTED` | Dec 21, 2026 to Dec 30, 2026 | The weather service's reports. **Attested-only** |

That is **54 versions**. Any other period answers `Pending`.

<!-- END generated:series -->

You can also ask from a terminal. This needs the Stellar CLI and nothing from this repo; `--send=no` only simulates the call:

<!-- BEGIN generated:ask -->

```bash
stellar contract invoke --network testnet --send=no \
  --id CBVSDUQG4T45LL46AL756NC4YGAOAWGSFBERFBLZ3JL2EF2F3HO4ADVR \
  --source-account GBBLB7QPLJVIL6XH2JS4VNQWRDJERJ264WPM6JRWAM6JWJJVUHHCJ4MK \
  -- resolve --series US_REAL_GDP_SAAR --period 20263 --policy '"FirstPrint"'
```

It answers `{"Ready":["34","ADV",1793277000]}` (3.4%). With `--policy '{"Label":"SECOND"}'` the same question answers `{"Ready":["43","SECOND",1795613400]}` (4.3%).

A contract that already reads SEP-40 prices, as Reflector's feeds give them, needs no new code if you can set its price source ([how that was tested](docs/EXAMPLES.md#a-market-built-for-token-prices)). Point it at the live price feed and ask for the estimate by name:

```bash
stellar contract invoke --network testnet --send=no \
  --id CDV2WADHD7PJABWUYY7R4DO2EIC7D5IZITLKCWFRM4TNQEPPNESI6OQZ \
  --source-account GBBLB7QPLJVIL6XH2JS4VNQWRDJERJ264WPM6JRWAM6JWJJVUHHCJ4MK \
  -- lastprice --asset '{"Other":"20263_SECOND"}'
```

The `price` it answers is `430000000000000`: 4.3%, in 14 decimals.

<!-- END generated:ask -->

<!-- BEGIN generated:fees -->

In the last `pnpm demo` run, the network charged at most **0.27 XLM** to record a figure and **0.04 XLM** to settle a market on it ([every operation](docs/COSTS.md)). US growth and inflation are 24 records a year, about 6.5 XLM at those fees.

<!-- END generated:fees -->

## Trust model, stated honestly

- **The government's hash authenticates the document**, not First Print. The oracle can't read mainnet, so it takes the attestors' word that a document matches the hash. If they signed a false match, `pnpm fp verify` would show it to anyone.
- **Extraction is open source and deterministic.** `pnpm verify:fixtures` reruns it offline on every committed PDF. `pnpm fp verify <commerce-tx>` reruns it against mainnet, BEA and the oracle.
- **In this version the author runs every attestor key and the admin key.** The admin rules on disputes. They are testnet keys.
- **None of our contracts can be upgraded**, and the market, the notes, the swap and the cover have no admin at all.
- **Weather, jobs and storm data are attested-only.** None of the agencies behind them posts a hash.
- **Next:** independent attestors, a council instead of one admin for disputes, and zkTLS proofs for agencies that don't post hashes.

Every check the contract makes, and what each party can and can't do: [docs/TRUST_MODEL.md](docs/TRUST_MODEL.md).

## Quickstart

You need Node ≥ 22.13 with pnpm 10.28, Rust through rustup (the repo pins 1.97.0 and the `wasm32v1-none` target) and the Stellar CLI 30.0.1. [AGENTS.md](AGENTS.md) has install lines and the expected output of every command.

```bash
pnpm install
```

```bash
pnpm demo
```

`pnpm demo` needs no keys and takes six to eight minutes. It builds the contracts, deploys a fresh oracle and market on testnet, and plays the whole story: markets, notes and a swap that settle on different estimates, cover that a revision triggers, a cancelled release, another author's market, four attempts to cheat that end as failed transactions, and a challenge that ends in refunds. It finishes with a table of explorer links.

Without a network, `pnpm verify:fixtures` hashes and extracts all 16 BEA PDFs, and `pnpm test` runs the tests. With Docker instead of testnet, run `pnpm demo:local`. Whenever the code changes, GitHub runs the tests, the offline checks, three minutes of fuzzing and that local demo ([latest runs](https://github.com/bilgin-kocak/first-print/actions/workflows/ci.yml)).

The web explorer is live at **https://bilgin-kocak.github.io/first-print/**, built from `main`, and runs locally with `pnpm web`:

| Ask the live oracle under four rules | Bet on tomorrow's high in New York |
|---|---|
| [![One question asked of the live oracle under four settlement rules](docs/screenshots/try.png)](https://bilgin-kocak.github.io/first-print/#try) | [![Two markets on New York's high on December 28, 2026, one on the evening report and one on the next morning's](docs/screenshots/weather.png)](https://bilgin-kocak.github.io/first-print/#weather) |
| **Try to cheat the live contracts.** Each refusal is the contract's own, and you can put it on the ledger. | **Check any version yourself.** The browser hashes BEA's PDF and compares it with the memo on mainnet. |
| [![Six attempts to cheat the live contracts, each refused with the contract's own error](docs/screenshots/attack.png)](https://bilgin-kocak.github.io/first-print/#attack) | [![Growth in Q3 2026: 3.4% in the first print and 4.3% in the second estimate, each version with the pattern of its hash](docs/screenshots/timeline.png)](https://bilgin-kocak.github.io/first-print/#timeline) |

[Opening a market](https://bilgin-kocak.github.io/first-print/#open) or [seeing cover pay out](https://bilgin-kocak.github.io/first-print/#cover) yourself takes about a minute: the page makes two throwaway accounts, one for each side, and the contract settles and pays. No wallet is needed for any of this.

## Deployed contracts and transactions

<!-- BEGIN generated:contracts -->

| Contract on testnet | ID | Deployed in |
|---|---|---|
| **Live oracle** | [`CBVSDUQG4T45LL46AL756NC4YGAOAWGSFBERFBLZ3JL2EF2F3HO4ADVR`](https://stellar.expert/explorer/testnet/contract/CBVSDUQG4T45LL46AL756NC4YGAOAWGSFBERFBLZ3JL2EF2F3HO4ADVR) | [`3352c9f723…`](https://stellar.expert/explorer/testnet/tx/3352c9f723699f3a8b03cf10666ddfeb5934400cf957af9dbfd67fe14e925741) |
| **Live storm aid** | [`CC2N4DOTTH4DMHP2T3YZLSHE7ULTYAQFPV4K72YI2QZBITJG6H3QLTVE`](https://stellar.expert/explorer/testnet/contract/CC2N4DOTTH4DMHP2T3YZLSHE7ULTYAQFPV4K72YI2QZBITJG6H3QLTVE) | [`47f73d8886…`](https://stellar.expert/explorer/testnet/tx/47f73d88866125ac8e4bc2117dfa86aa5681ffe5c2a74b423f9959c2f983d1d0) |
| **Live market** | [`CCAFCSVTCRRP2BHLTX4AEBB664NMVH7TPFBGLY2VQYJCAARCJOWYGHRV`](https://stellar.expert/explorer/testnet/contract/CCAFCSVTCRRP2BHLTX4AEBB664NMVH7TPFBGLY2VQYJCAARCJOWYGHRV) | [`01b284881d…`](https://stellar.expert/explorer/testnet/tx/01b284881d7d0dc861c82372d1f81ea2d6fa5e2022bbb77b44ca48212b2bde63) |
| **Live price feed** (SEP-40) | [`CDV2WADHD7PJABWUYY7R4DO2EIC7D5IZITLKCWFRM4TNQEPPNESI6OQZ`](https://stellar.expert/explorer/testnet/contract/CDV2WADHD7PJABWUYY7R4DO2EIC7D5IZITLKCWFRM4TNQEPPNESI6OQZ) | [`f4f5c117ca…`](https://stellar.expert/explorer/testnet/tx/f4f5c117ca9be4757ac53927b7048b3a6edd62778885e98e7db463d21891a151) |
| **Live revision cover** | [`CA42G2K5ZAH745VJDZTUMGX5NASWQWHZ72WU747ASTA7Z5IVHQQGNRAU`](https://stellar.expert/explorer/testnet/contract/CA42G2K5ZAH745VJDZTUMGX5NASWQWHZ72WU747ASTA7Z5IVHQQGNRAU) | [`147b4270d2…`](https://stellar.expert/explorer/testnet/tx/147b4270d2bccb3cc7584dc6c731a3783cc54c517f8cb3cb793e70c998491f1d) |
| Oracle of the last `pnpm demo` run | [`CAOLCJZTFIO6J5724AWLTQGSRWY5L6LKCUE5PGP3DQEVDCPPDAQURPZA`](https://stellar.expert/explorer/testnet/contract/CAOLCJZTFIO6J5724AWLTQGSRWY5L6LKCUE5PGP3DQEVDCPPDAQURPZA) | [`69700cecc1…`](https://stellar.expert/explorer/testnet/tx/69700cecc119a0a624158fbd7625fda53c8d9f32671b3d4c1c70d5f3d8fb1f16) |
| Its storm aid | [`CCGWKIG6CB2ST5ZN5TYF3SUBDXFJQY2L62SIE4FOQLZMXOKKC5CAPKSA`](https://stellar.expert/explorer/testnet/contract/CCGWKIG6CB2ST5ZN5TYF3SUBDXFJQY2L62SIE4FOQLZMXOKKC5CAPKSA) | [`5d98417797…`](https://stellar.expert/explorer/testnet/tx/5d9841779720b55a1a69d773e7f732cf0291ed1dd633aac3888f1206a70e1daf) |
| Its market | [`CD5A6OOFQRHEXO2CYYD6G4A2ZGSGRXATJCAKLW7CMKNCQCKP7ENNQ5DC`](https://stellar.expert/explorer/testnet/contract/CD5A6OOFQRHEXO2CYYD6G4A2ZGSGRXATJCAKLW7CMKNCQCKP7ENNQ5DC) | [`ca9c42ece0…`](https://stellar.expert/explorer/testnet/tx/ca9c42ece006bbe443507841cf07b504f37e6b341613b1be7bb6a815918b3b6a) |
| Its price feed | [`CDKQF2OTYKTEAQEJODD5XWABEKX3YZ3PBJOY2AODPZLFDULDWHGT5SE7`](https://stellar.expert/explorer/testnet/contract/CDKQF2OTYKTEAQEJODD5XWABEKX3YZ3PBJOY2AODPZLFDULDWHGT5SE7) | [`d1a25d4294…`](https://stellar.expert/explorer/testnet/tx/d1a25d4294fe9036e3e6af93d4fbcc8c0c0daaed12f1595a5e0849b12848b2bc) |
| Its swap on a revision | [`CD2WVTR56FCXIZH6XPX5Z2GJCCH2F6HF3BOY7TJSGFAVNTX365VC3EBW`](https://stellar.expert/explorer/testnet/contract/CD2WVTR56FCXIZH6XPX5Z2GJCCH2F6HF3BOY7TJSGFAVNTX365VC3EBW) | [`4fd41c0276…`](https://stellar.expert/explorer/testnet/tx/4fd41c0276f28e975ec2277b74d72898f36789af32a7a8e5de2f814657765bf4) |
| Its revision cover | [`CAYPNIDAJBLYF2A6DTNYMXKZ64CXHJXFY5KJZRITQZATRKAOYQD53D3M`](https://stellar.expert/explorer/testnet/contract/CAYPNIDAJBLYF2A6DTNYMXKZ64CXHJXFY5KJZRITQZATRKAOYQD53D3M) | [`719cdaa657…`](https://stellar.expert/explorer/testnet/tx/719cdaa6575a6a4a73aaa3ed564fcfb5b948829516b6a6affd2e3102910d8a39) |

<!-- END generated:contracts -->

[docs/DEPLOYMENTS.md](docs/DEPLOYMENTS.md) has every step of the demo run, every version, all 16 BEA documents with their Commerce postings, the wasm hashes and the costs.

### What has settled

We opened, funded and settled all of these ourselves, in one run of `pnpm demo`:

<!-- BEGIN generated:settled -->

| Settled in the last `pnpm demo` run | On which version | Outcome | Transaction |
|---|---|---|---|
| Aid after Hurricane Patricia, part 1 of 2 (attested-only figures) | `FirstPrint` | **3 families got 10 XLM each** on UPDATE 920 mb | [`e473d9f55c…`](https://stellar.expert/explorer/testnet/tx/e473d9f55c7a93d7ab53ea99272b3da84fd79f6182d9e144db2e638b12eb2fe1) |
| Aid after Hurricane Patricia, part 2 of 2 (attested-only figures) | `Label(REPORT)` | **30 XLM went back to the fund** on REPORT 932 mb | [`708d0a91db…`](https://stellar.expert/explorer/testnet/tx/708d0a91dbce465fd1c2422ee360385930e2d68d952ae53dfac4dcb212eab3a3) |
| Aid after Hurricane Melissa, part 1 of 2 (attested-only figures) | `FirstPrint` | **3 families got 10 XLM each** on UPDATE 892 mb | [`8180499ce0…`](https://stellar.expert/explorer/testnet/tx/8180499ce0b449a47dfb608ca065dd7565cddc23cb46abd654bda12a6a24e9d2) |
| Aid after Hurricane Melissa, part 2 of 2 (attested-only figures) | `Label(REPORT)` | **3 families got 10 XLM each** on REPORT 897 mb | [`de1f6ca8f0…`](https://stellar.expert/explorer/testnet/tx/de1f6ca8f01239bdae9f445a0a2a79c9854397242bc1afc186d01acd2ab43221) |
| Market: Was Q3 2026 real GDP growth above 4.0%? (first print) | `FirstPrint` | **NO** on ADV 3.4% | [`b254bad72b…`](https://stellar.expert/explorer/testnet/tx/b254bad72b820ec0cca83c4c2d179a69db043bce1d66ae91f80f46995d07399d) |
| Market: Was Q3 2026 real GDP growth above 4.0%? (second estimate) | `Label(SECOND)` | **YES** on SECOND 4.3% | [`583d7cd7b3…`](https://stellar.expert/explorer/testnet/tx/583d7cd7b39ae9ac857e0e581275481d28670f2578449e62b40e1884af0c9a0c) |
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

### Live markets

**New York's next high.** Two markets a day, and [anyone can bet](https://bilgin-kocak.github.io/first-print/#weather) from a browser until the day begins in New York:

<!-- BEGIN generated:days -->

| New York's day | Question | Betting closes | Evening report | Morning report |
|---|---|---|---|---|
| Jan 2, 2027 | Warmer than 42°F? | 2027-01-02 05:00 UTC | not recorded yet | not recorded yet |
| Jan 1, 2027 | Warmer than 44°F? | 2027-01-01 05:00 UTC | not recorded yet | not recorded yet |
| Dec 31, 2026 | Warmer than 44°F? | 2026-12-31 05:00 UTC | not recorded yet | not recorded yet |
| Dec 30, 2026 | Warmer than 45°F? | 2026-12-30 05:00 UTC | [44°F](https://stellar.expert/explorer/testnet/tx/510c456a35c1f457c77f161c3bc28d10a38f875df73e0214e4407115c67e1665), **NO** in [`34f655eca6…`](https://stellar.expert/explorer/testnet/tx/34f655eca681c2ed2e435b486fa802211c2530270ebd05bb0dcddc25b5bc2622) | [44°F](https://stellar.expert/explorer/testnet/tx/cc8cd4c82ed5390c73fac43bc34b75fc5690c9bf56c382757a56fdbf73ade57e) |
| Dec 29, 2026 | Warmer than 46°F? | 2026-12-29 05:00 UTC | [45°F](https://stellar.expert/explorer/testnet/tx/58a63c03f20698a3fde61e5d1fa8d2a5ef8f2b53a697dbb1b65db2dfdc0a794c), **NO** in [`8efe4b1a83…`](https://stellar.expert/explorer/testnet/tx/8efe4b1a83d183484e83527d3dae0082b72a0a32de41fb249293f2c6e198d717) | [45°F](https://stellar.expert/explorer/testnet/tx/474bb9a3c8f44a9509bec8378c261ac7c2ba339811055b653a3120aef6e52d63), **NO** in [`f8bad0cf05…`](https://stellar.expert/explorer/testnet/tx/f8bad0cf05162815d7ee7934f845d6c4e8a0187e4325f188e9380532a23b5d5b) |
| Dec 28, 2026 | Warmer than 49°F? | 2026-12-28 05:00 UTC | [46°F](https://stellar.expert/explorer/testnet/tx/d0123fb1f4dd31bc5234a2da4352eca4c5f7960e4fb0bf58b6dd0b1182fb665f), **NO** in [`f0fef9be72…`](https://stellar.expert/explorer/testnet/tx/f0fef9be72345fb7b15b681b962503576766becedefc5be890aa4a63ca0b2bd4) | [46°F](https://stellar.expert/explorer/testnet/tx/daeff009c1f2fe4c7fb82b19e2bb156e5fc729776a177a4b86696930197e497e), **NO** in [`b10a8a6ebc…`](https://stellar.expert/explorer/testnet/tx/b10a8a6ebc42534d01005d6ddd403013e7b031698f0d1876f38290513d28c1a9) |
| Dec 27, 2026 | no market | — | [47°F](https://stellar.expert/explorer/testnet/tx/0d9ec3d5bfba1800387fc5aac7f690a1ea977acdf90abc34ad45018cd71b5e5b) | [47°F](https://stellar.expert/explorer/testnet/tx/19eec190f688f82ee3a7e9b0c5a0b408a68ae1847d850180835585db8fb18ef2) |

An hourly job records the reports, settles the days that are over and opens the next ones until 2027-01-31. A day without a readable report refunds everyone. [Every day so far](docs/DEPLOYMENTS.md#new-yorks-daily-high-attested-only).

<!-- END generated:days -->

**US growth and jobs.** Market 0 opened two days before BEA's third estimate of Q3 2026. BEA published it on Dec 23, but Commerce hadn't posted its hash by the market's deadline on Dec 28. So the market settled as void and refunded every stake, and the [watcher's log](docs/LIVE_CAPTURE.md) shows it. The other four opened on Dec 24, 2026, before the figures they ask about were out. Until the time in the table, **[anyone can bet on them](https://bilgin-kocak.github.io/first-print/#next)** from a browser. Each question has two markets, one on the first print and one on the estimate that follows. The two on growth may end in refunds, because [BEA's PDF is ending](#limitations-and-roadmap):

<!-- BEGIN generated:open -->

| # | Live market | On which version | Betting closes | Without a figure, refunds from | Outcome |
|---|---|---|---|---|---|
| 0 | Will BEA's third estimate of Q3 2026 real GDP growth be ≥ 4.3%? | `Label(THIRD)` | 2026-12-23 13:29 UTC | 2026-12-28 12:00 UTC | **VOID** in [`5f9a3174d2…`](https://stellar.expert/explorer/testnet/tx/5f9a3174d27f3ea4ba26581a852347b7b4cad7c88a9b6c177b6c44985478da29) |
| 13 | Did the US add more than 75,000 jobs in December 2026? | `FirstPrint` | 2027-01-08 13:29 UTC | 2027-01-15 13:30 UTC | not settled |
| 14 | Did the US add more than 75,000 jobs in December 2026? | `Label(REV1)` | 2027-01-08 13:29 UTC | 2027-02-12 13:30 UTC | not settled |
| 15 | Was Q4 2026 US real GDP growth above 1.5%? | `FirstPrint` | 2027-01-28 13:29 UTC | 2027-02-04 13:30 UTC | not settled |
| 16 | Was Q4 2026 US real GDP growth above 1.5%? | `Label(SECOND)` | 2027-01-28 13:29 UTC | 2027-03-04 13:30 UTC | not settled |

<!-- END generated:open -->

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

The live market and our contracts in the `pnpm demo` run can be checked the same way. To rebuild them yourself, run `pnpm build:contracts`, then `pnpm check:wasm`. This is the check that [SEP-55](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0055.md) describes, except for the `source_repo` entry it wants inside the wasm: adding that would change the code the live oracle already runs.

## What's real and what's simplified

**Real:** Commerce's postings on mainnet, BEA's documents, the hash matches and the extracted values, the contracts on testnet, and every settlement and payout above. Stellar Hedge's contracts are byte for byte the ones its author published.

**Simplified:**
- One operator holds all attestor keys and the admin key.
- Stakes are testnet XLM.
- No outside project uses First Print yet. We deployed and funded our own copy of Stellar Hedge, and [Fermata](#who-its-for) is the author's own.
- The demo markets are replays on releases that are already out. The live ones aren't: betting on each closes before its figure is published.
- The demo's challenge window is 30 s and the live oracle's is 1 h. A production deployment would use 24 h.

## Who it's for

- **Weather markets.** They come first, because they pay every day on a number that is given twice and sometimes corrected later. A bettor sees which report counts before betting. A market builder gets both reports on chain, and asks for one with one call: `resolve(NYC_HIGH_TEMP_F, 20261229, Label(MORNING))`. New York is the first city.
- **Prediction markets** on official statistics, which [already write down](docs/EVIDENCE.md#the-rule-is-usually-a-sentence) which estimate counts. [Dozens are being built for Stellar](docs/EVIDENCE.md#who-builds-markets-on-stellar-and-what-chainlinks-feeds-give-them), and [another author's market](docs/EXAMPLES.md#a-market-built-for-token-prices) settled on First Print's price feed without a change to its code.
- **People on the wrong side of a revision.** Kalshi pays on the first figure. Someone who needs the final one can buy [cover](docs/EXAMPLES.md#cover-against-a-revision), which pays if a later figure changes the answer.
- **Notes and swaps linked to growth or inflation.** [The note](docs/EXAMPLES.md#a-gdp-linked-note) and [the swap](docs/EXAMPLES.md#a-swap-on-the-revision) carry the version in their terms.
- **Parametric insurance**, which pays by a measured number without a claim. A storm's pressure at landfall is estimated twice too.
- **Contracts with a price adjustment clause.** The US statistics agency tells their writers to [name the version](docs/EVIDENCE.md#the-rule-is-usually-a-sentence) of the price index they follow. First Print has no producer price series yet.
- **Tokenized funds** that need a trail from an agency's document to the value on chain. A fund of US inflation-protected bonds is [already a token on Stellar mainnet](docs/EVIDENCE.md#the-rule-is-usually-a-sentence).

The first other project to build on it is the author's own. [Fermata](https://github.com/bilgin-kocak/fermata-stellar) holds an AI agent's payment until there is proof of delivery, and [its new contract](https://github.com/bilgin-kocak/fermata-stellar/tree/main/contracts/figure) asks First Print whether a figure that the agent bought is right. In a test on testnet, the question was the second estimate of Q3 2026. The answer 4.3% [paid the vendor](https://stellar.expert/explorer/testnet/tx/d3316a6c42367df10419456e07d0d65244cf0dc4870ad89fa9009fcdc7cb1d3e), and the outdated 3.4% [refunded the agent](https://stellar.expert/explorer/testnet/tx/c0c6781dc1e83f79cd5a1de94cd6b3d0e1a1842bf1b988738e8c5f95f4a2c3f5).

**Who would pay for it.** Reading the oracle is free, and [the fees for recording figures](#use-it-in-your-contract) are small. Independent attestors will be the real cost, because each of them has to fetch, check and sign every document. The platforms that settle on a series could share that cost. Nobody pays for First Print today.

## Limitations and roadmap

- **No outside audit.** The contracts have tests, property tests and a fuzz target, but nobody else has reviewed them. [SECURITY.md](SECURITY.md) says what would count as a hole and how to report one.
- **Two figures from BEA's release.** Extraction covers real GDP growth and the change in PCE prices, both as a quarter's change at an annual rate. Anything else is refused, not guessed.
- **BEA's PDF is ending.** BEA says this release will be [posted in HTML only from January 2027](https://www.bea.gov/data/gdp/gross-domestic-product), and we found no statement of what Commerce will hash then. A second extractor already reads BEA's web page, and it agrees with the PDF on all 16 releases. But the memo stays the gate: until a document hashes to it, nothing is attested, and markets that wait for that estimate refund.
- **Postings lag releases.** Commerce has posted between half an hour and more than a day after BEA publishes, so contracts settle that much later.
- **Smaller limits**, such as annual updates and renamed releases, are in [docs/TRUST_MODEL.md](docs/TRUST_MODEL.md#limits-worth-knowing).

**Roadmap:** independent attestors with staking, a dispute council, zkTLS proofs for agencies that don't post hashes, more series, and mainnet.

## How this was built

- **When.** The code was written from Dec 20, 2026 for Stellar Hacks: Full Orbit. The git history is the record.
- **AI assistance.** It was written with an AI coding assistant (Claude Code), working from [docs/SPEC.md](docs/SPEC.md) and [docs/PLAN.md](docs/PLAN.md). The voice in the demo video is synthetic.
- **Third-party libraries.** Rust: `soroban-sdk`, plus `proptest`, `ed25519-dalek`, `sha2` and `libfuzzer-sys` for tests. TypeScript: `@stellar/stellar-sdk`, `pdfjs-dist`, `@noble/hashes`, `@noble/curves` and `commander`. Web: React and Vite. Tests: Vitest and Testing Library.

## License

[Apache-2.0](LICENSE). The BEA documents in `fixtures/bea/` and `fixtures/bea-html/` are US government works.
