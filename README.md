<img src="docs/brand/logo.svg" alt="First Print logo" width="96" align="right">

# First Print

[![Tests and checks on every change](https://github.com/bilgin-kocak/first-print/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/bilgin-kocak/first-print/actions/workflows/ci.yml)

**Official numbers get revised. First Print lets a Stellar contract choose, before any money moves, which version it will pay on.**

It runs on Stellar testnet. In this version one developer holds every key, and all settlements shown here are our own demo ([what's real and what's simplified](#whats-real-and-whats-simplified)).

> *When reality gets revised, which version should your smart contract believe?*

[![One question, two official answers: the first print of 3.4% settles NO, the second estimate of 4.3% settles YES](docs/screenshots/hero.png)](https://bilgin-kocak.github.io/first-print/)

**[Watch the 90-second demo](https://youtu.be/Be2tVrXFwQE)** ([every scene, and where to check it](docs/DEMO.md)), or try it yourself:

**[Ask the live oracle](https://bilgin-kocak.github.io/first-print/#try)** · **[Bet on a number that isn't out yet](https://bilgin-kocak.github.io/first-print/#next)** · **[Try to cheat it](https://bilgin-kocak.github.io/first-print/#attack)** · **[Use it in your contract](#use-it-in-your-contract)**

The first three run against the live contracts from your browser, and you need no wallet.

- **The oracle** keeps every version of an official figure as a record of its own and never overwrites one. For US growth and inflation, each record carries the hash that the US Department of Commerce itself posted on Stellar mainnet.
- **A contract** names its version when it is created: the *first print* (the first figure the agency publishes), a *named estimate* such as the second, or the value *as of a date*.
- **Our demo has settled** markets, two GDP-linked notes, a swap on the revision between them, and our own copy of a market that another author wrote for token prices. [Every transaction](#deployed-contracts-and-transactions) is linked.
- **You can check it yourself.** `pnpm fp verify 2026-11-25` compares BEA's report with the government's hash and our live oracle, and needs no keys. GitHub runs more than 1,100 tests, and the whole demo on a local network, [on every change to the code](https://github.com/bilgin-kocak/first-print/actions/workflows/ci.yml).

## The problem

**Two contracts asked the same question. One paid NO, the other paid YES, and both were right.** The US Bureau of Economic Analysis (BEA) normally estimates each quarter's growth three times. For Q3 2026 its first two estimates fall on opposite sides of 4.0%:

<!-- BEGIN generated:problem -->

| Q3 2026 estimate | Released by BEA | Real GDP growth | SHA-256 of BEA's PDF = Commerce's memo | “Above 4.0%?” on testnet |
|---|---|---|---|---|
| Advance | 2026-10-29 12:30 UTC | **3.4%** | ✅ [`43eb3ff0c3…`](https://stellar.expert/explorer/public/tx/43eb3ff0c30c09630cb2a9eae95c25bfb56ed52eb32d43ba8842404a7da354a3) on Stellar mainnet | **NO**, settled in [`6502b98004…`](https://stellar.expert/explorer/testnet/tx/6502b9800438f22a66c7231358329c3e44c45b5fe433aae287c58856bb154ac3) |
| Second | 2026-11-25 13:30 UTC | **4.3%** | ✅ [`1380dc13b6…`](https://stellar.expert/explorer/public/tx/1380dc13b6042fd7249a8e86ba6b67dfae1adcc7ceaea9d930fd7c5a9844c7f3) on Stellar mainnet | **YES**, settled in [`ec76e15bb8…`](https://stellar.expert/explorer/testnet/tx/ec76e15bb8a5f173fc2f46ed1e3fd8dfd3a60992abe5e484bea092a0e45415ee) |

<!-- END generated:problem -->

A contract that asks "what was Q3 growth?" without saying *which* estimate can pay either side, depending on the day it settles.

<!-- BEGIN generated:coupons -->

The same choice sets what a bond pays. On testnet, two GDP-linked notes with the same terms paid [44 XLM](https://stellar.expert/explorer/testnet/tx/eb07e80b3d8c4d24c309f122a5591126185d571a76c0c14dd07fa43f20f3cd65) on the first print and [53 XLM](https://stellar.expert/explorer/testnet/tx/79032c4e3b3f63c448604799bd5fe2067865d3f17615927842ab669f5324f808) on the second estimate, and a [swap on the revision](docs/EXAMPLES.md#a-swap-on-the-revision) paid the [9 XLM](https://stellar.expert/explorer/testnet/tx/293f2f225720570cc39c7d6ab8491dc2f3ef16329613cedcd15f838908dbc5e5) between them: **44 + 9 = 53**.

<!-- END generated:coupons -->

<!-- BEGIN generated:often -->

We compared every question that Kalshi has settled on US jobs and growth with the next two official estimates of the same number. After **30 of 44 jobs reports** and **11 of 22 quarters**, a later estimate changed an answer that had already been paid. Counted by question, that is 74 of 601, or 12% ([every question and figure](docs/EVIDENCE.md#a-revision-often-changes-an-answer-that-was-already-paid)).

<!-- END generated:often -->

It isn't only GDP, and it isn't only prediction markets. In each of these cases there were two figures to pay on, and two outcomes:

<!-- BEGIN generated:cases -->

| Who pays on an official number | One figure | The other figure | On First Print |
|---|---|---|---|
| **Pensions and savings bonds.** In 2000 the US [found an error](docs/EVIDENCE.md#in-2000-one-correction-had-two-answers) in the price index that both follow. | As first published: the **bonds** stayed on it, because their rules said so | Corrected: about **50 million people** were paid the difference, after an act of Congress | The bonds' rule is one parameter. A swap pays the difference between two versions by itself. |
| **Prediction markets.** [Kalshi asked](docs/EVIDENCE.md#in-2025-a-market-settled-before-its-number-existed): “Will real GDP increase by more than 4.0% in Q3 2025?” BEA cancelled the estimate that its rule named. The market settled anyway, on the 3.8% of Q2 2025. | 3.8%: settled **NO** | 4.3%, a month later: would be **YES** | A market on the cancelled estimate refunds everyone. One on the first figure BEA published pays YES. |
| **Contracts that follow an index.** [Ampleforth's token](docs/EVIDENCE.md#in-2023-a-revision-threw-off-a-live-contract) on Ethereum follows a dollar target. BEA revised its price index and moved the base year, and the contract kept the old base. | $1.104: **wrong** for 11 days | $1.166, after a token vote | A contract that asks for both months as of one date gets two figures on one scale. |
| **Storm insurance.** What did [Mexico's $100 million bond](docs/EVIDENCE.md#in-2015-a-storm-bond-had-two-figures-to-pay-on) pay after Hurricane Patricia? Its terms named the final report. | 920 mb that evening: would be **$100 million** | 932 mb in the final report: **$50 million** paid | A contract that names the final report waits for it, as the bond did. |
| **Bonds linked to growth or inflation.** [Did Argentina owe](docs/EVIDENCE.md#it-has-already-been-to-court) its bondholders for 2013? Growth was 2.93%. The target was written in old prices, and one clause could be read two ways. | Target 3.22%: **nothing** owed | Target 1.26%: about **€1.33 billion** owed, two courts said | The series, the quarter and the version are fixed when the note is issued. |

None of them used First Print. The same choice stands in the terms of $2.19 trillion of US inflation-protected bonds, and in the terms behind [**98.8% of everything traded on Kalshi**](docs/EVIDENCE.md#market-terms-already-say-that-later-revisions-dont-count), 268.5 billion contracts on sports, crypto prices, elections, the weather and more. On Polymarket, which pays out on chain, 140 of the 600 largest events of the past year have it in their rules, with **$3.8 billion** traded. Today that choice is [a sentence](docs/EVIDENCE.md#the-rule-is-usually-a-sentence), which is enough where people settle the contract. A contract that settles by itself can't read a sentence. First Print makes the version a contract parameter, and the oracle enforces it.

<!-- END generated:cases -->

## Why Stellar

<!-- BEGIN generated:stellar -->

Of Commerce's first posting, the Stellar Development Foundation [wrote](https://stellar.org/blog/foundation-news/department-of-commerce-posts-gdp-data-on-stellar): “Having this data onchain also makes real-world data available for DeFi.” Among the uses it quoted are “real-time prediction markets for macroeconomic developments” and “tokenized government bonds”. Government debt is there already: when Q3 2026 closed, [Blockworks counted](https://blockworks.com/api/investor-report/stellar-token-holder-report-q3-2026/pdf) tokens for **$1.12 billion** of US Treasury debt and **$319 million** of other governments' debt. A bond that pays by growth or inflation, like a market on either, has to say which version of the figure counts.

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
| `AttestedOnly` | Only the attestors' signatures, because the agency posts no hash. US jobs figures and hurricane pressures are attested-only. The site and these documents say so next to each figure. A contract sees the tier in `vintages`; `resolve` returns the value without it. |

### Use it in your contract

**Copy one file and make one call.** [`examples/first_print.rs`](examples/first_print.rs) goes into your contract's `src/` and needs nothing but the `soroban-sdk` you already use. We built the same small contract with the newest release of every major version since 22, and each build read the oracle ([`pnpm check:sdk`](.github/workflows/sdk.yml)).

This is how the [GDP-linked note](docs/EXAMPLES.md#a-gdp-linked-note) works out its coupon ([full contract](examples/note/src/lib.rs)):

<!-- BEGIN generated:integration -->

```rust
/// Base rate plus GDP growth, in basis points, between zero and the cap.
fn coupon(env: &Env, t: &Terms) -> Result<i128, Error> {
    let gdp = Symbol::new(env, "US_REAL_GDP_SAAR");
    match FirstPrintClient::new(env, &t.oracle).resolve(&gdp, &t.period, &t.policy) {
        // 43 is 4.3%, so one unit is 10 basis points.
        Resolution::Ready(growth, _label, _released_at) => {
            Ok((t.base_bps + growth * 10).clamp(0, t.cap_bps))
        }
        // The release was cancelled, or it is still missing after `fallback_at`.
        Resolution::Unavailable => Ok(t.base_bps),
        Resolution::Pending if env.ledger().timestamp() >= t.fallback_at => Ok(t.base_bps),
        Resolution::Pending => Err(Error::NotFinalYet),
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
| `US_PAYEMS_CHG` | US total nonfarm payroll change, thousands (BLS). `147` is 147K | `202506` is Jun 2025 | `FIRST`, `REV1`, `REV2`, `BENCH` | Jun 2025 | BLS figures from the St. Louis Fed's archive. **Attested-only** |
| `NHC_LANDFALL_MB` | Central pressure of a hurricane at landfall, millibars (US National Hurricane Center). `920` is 920 mb | `2015220` is EP202015, Hurricane Patricia | `UPDATE`, `REPORT` | Hurricane Patricia | The hurricane center's bulletin and final report. **Attested-only** |

That is **28 versions**. Any other period answers `Pending`.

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

In the last `pnpm demo` run, the network charged at most **0.14 XLM** to record a figure and **0.02 XLM** to settle a market on it ([every operation](docs/COSTS.md)).

<!-- END generated:fees -->

## Trust model, stated honestly

- **The government's hash authenticates the document**, not First Print. The oracle can't read mainnet, so it takes the attestors' word that a document matches the hash. If they signed a false match, `pnpm fp verify` would show it to anyone.
- **Extraction is open source and deterministic.** `pnpm verify:fixtures` reruns it offline on every committed PDF. `pnpm fp verify <commerce-tx>` reruns it against mainnet, BEA and the oracle.
- **In this version the author runs every attestor key and the admin key.** The admin rules on disputes. They are testnet keys.
- **None of our contracts can be upgraded**, and the market, the notes and the swap have no admin at all.
- **Jobs and storm data are attested-only.** Neither the Bureau of Labor Statistics nor the National Hurricane Center posts a hash.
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

`pnpm demo` needs no keys and takes six to eight minutes. It builds the contracts, deploys a fresh oracle and market on testnet, and plays the whole story: markets, notes and a swap that settle on different estimates, a cancelled release, another author's market, four attempts to cheat that end as failed transactions, and a challenge that ends in refunds. It finishes with a table of explorer links.

Without a network, `pnpm verify:fixtures` hashes and extracts all 16 BEA PDFs, and `pnpm test` runs the tests. With Docker instead of testnet, run `pnpm demo:local`. Whenever the code changes, GitHub runs the tests, the offline checks, three minutes of fuzzing and that local demo ([latest runs](https://github.com/bilgin-kocak/first-print/actions/workflows/ci.yml)).

The web explorer is live at **https://bilgin-kocak.github.io/first-print/**, built from `main`, and runs locally with `pnpm web`:

| Ask the live oracle under four rules | Bet on a number that isn't out yet |
|---|---|
| [![One question asked of the live oracle under four settlement rules](docs/screenshots/try.png)](https://bilgin-kocak.github.io/first-print/#try) | [![Two markets on the December 2026 jobs figure, one on the first print and one on the first revision](docs/screenshots/next.png)](https://bilgin-kocak.github.io/first-print/#next) |
| **Try to cheat the live contracts.** Each refusal is the contract's own, and you can put it on the ledger. | **Check any version yourself.** The browser hashes BEA's PDF and compares it with the memo on mainnet. |
| [![Six attempts to cheat the live contracts, each refused with the contract's own error](docs/screenshots/attack.png)](https://bilgin-kocak.github.io/first-print/#attack) | [![Q3 2026 versions, each with the pattern of its hash](docs/screenshots/timeline.png)](https://bilgin-kocak.github.io/first-print/#timeline) |

[Opening a market yourself](https://bilgin-kocak.github.io/first-print/#open) takes about a minute: the page makes two throwaway accounts, bets both sides, and the contract settles and pays. No wallet is needed for any of this.

## Deployed contracts and transactions

<!-- BEGIN generated:contracts -->

| Contract on testnet | ID | Deployed in |
|---|---|---|
| **Live oracle** | [`CBVSDUQG4T45LL46AL756NC4YGAOAWGSFBERFBLZ3JL2EF2F3HO4ADVR`](https://stellar.expert/explorer/testnet/contract/CBVSDUQG4T45LL46AL756NC4YGAOAWGSFBERFBLZ3JL2EF2F3HO4ADVR) | [`3352c9f723…`](https://stellar.expert/explorer/testnet/tx/3352c9f723699f3a8b03cf10666ddfeb5934400cf957af9dbfd67fe14e925741) |
| **Live market** | [`CCAFCSVTCRRP2BHLTX4AEBB664NMVH7TPFBGLY2VQYJCAARCJOWYGHRV`](https://stellar.expert/explorer/testnet/contract/CCAFCSVTCRRP2BHLTX4AEBB664NMVH7TPFBGLY2VQYJCAARCJOWYGHRV) | [`01b284881d…`](https://stellar.expert/explorer/testnet/tx/01b284881d7d0dc861c82372d1f81ea2d6fa5e2022bbb77b44ca48212b2bde63) |
| **Live price feed** (SEP-40) | [`CDV2WADHD7PJABWUYY7R4DO2EIC7D5IZITLKCWFRM4TNQEPPNESI6OQZ`](https://stellar.expert/explorer/testnet/contract/CDV2WADHD7PJABWUYY7R4DO2EIC7D5IZITLKCWFRM4TNQEPPNESI6OQZ) | [`f4f5c117ca…`](https://stellar.expert/explorer/testnet/tx/f4f5c117ca9be4757ac53927b7048b3a6edd62778885e98e7db463d21891a151) |
| Oracle of the last `pnpm demo` run | [`CCJXHVRCRSCDAUE3JTAZYH242T5ZKY7FZFADJ7AVUNVPTFPK7XCSITLZ`](https://stellar.expert/explorer/testnet/contract/CCJXHVRCRSCDAUE3JTAZYH242T5ZKY7FZFADJ7AVUNVPTFPK7XCSITLZ) | [`5644478e92…`](https://stellar.expert/explorer/testnet/tx/5644478e929f6975cded4cfd8007aff76c355f59e7ef68243f7a8854177d32e7) |
| Its market | [`CBVUOPT6BYGZRBZOU4Y6VUEFI2WSCTVISAM6KKMAQWSCUP6QH7QHUIM7`](https://stellar.expert/explorer/testnet/contract/CBVUOPT6BYGZRBZOU4Y6VUEFI2WSCTVISAM6KKMAQWSCUP6QH7QHUIM7) | [`0399bc54c7…`](https://stellar.expert/explorer/testnet/tx/0399bc54c73a1492856110d69d4c7f1c52f93675e72846eac3258c9a3e43d085) |
| Its price feed | [`CBMIU7ZQVG4BZD323N2R3UX7IED7WJMNDJQU72QXZCYXC4OGSYT77N4H`](https://stellar.expert/explorer/testnet/contract/CBMIU7ZQVG4BZD323N2R3UX7IED7WJMNDJQU72QXZCYXC4OGSYT77N4H) | [`bd283ef4e9…`](https://stellar.expert/explorer/testnet/tx/bd283ef4e9a5bb5b3cc7dd01b5576d303dc93084ffeac1e2d67fab813da8a5d0) |
| Its swap on a revision | [`CDWPBWOY6GPFQ5OR33YDHGBHMXCPLCIYKHJ3U673TVSELH72NTPVT233`](https://stellar.expert/explorer/testnet/contract/CDWPBWOY6GPFQ5OR33YDHGBHMXCPLCIYKHJ3U673TVSELH72NTPVT233) | [`eb7238edd0…`](https://stellar.expert/explorer/testnet/tx/eb7238edd04c11b04e35bc5f06dc89071e69e1c28d54899393734f63889d8ba5) |

<!-- END generated:contracts -->

[docs/DEPLOYMENTS.md](docs/DEPLOYMENTS.md) has every step of the demo run, every version, all 16 BEA documents with their Commerce postings, the wasm hashes and the costs.

### What has settled

We opened, funded and settled all of these ourselves, in one run of `pnpm demo`:

<!-- BEGIN generated:settled -->

| Settled in the last `pnpm demo` run | On which version | Outcome | Transaction |
|---|---|---|---|
| Market: Was Q3 2026 real GDP growth above 4.0%? (first print) | `FirstPrint` | **NO** on ADV 3.4% | [`6502b98004…`](https://stellar.expert/explorer/testnet/tx/6502b9800438f22a66c7231358329c3e44c45b5fe433aae287c58856bb154ac3) |
| Market: Was Q3 2026 real GDP growth above 4.0%? (second estimate) | `Label(SECOND)` | **YES** on SECOND 4.3% | [`ec76e15bb8…`](https://stellar.expert/explorer/testnet/tx/ec76e15bb8a5f173fc2f46ed1e3fd8dfd3a60992abe5e484bea092a0e45415ee) |
| Market: Was Q2 2026 real GDP growth at least 1.0% in the advance estimate? | `Label(ADV)` | **VOID**, everyone refunded: nobody is paid on a disputed value | [`eb15d43a61…`](https://stellar.expert/explorer/testnet/tx/eb15d43a61e6b76dc0f109d706e16905938414dc46ad1022f6b20c42b7a18493) |
| Market: Was Q3 2025 real GDP growth above 4.0%? (advance estimate) | `Label(ADV)` | **VOID**, everyone refunded: the number it named will never exist | [`28683c7e79…`](https://stellar.expert/explorer/testnet/tx/28683c7e7992e31497db821b5e24d91848fef3a043f476d466498831e33fb62f) |
| Market: Was Q3 2025 real GDP growth above 4.0%? (first print) | `FirstPrint` | **YES** on INITIAL 4.3% | [`85f0d1f42e…`](https://stellar.expert/explorer/testnet/tx/85f0d1f42ec1d76e4841b2e45ea125d539b1cb8245a797b99f547257b48901b2) |
| GDP-linked note on 1000 XLM | `FirstPrint` | **44 XLM** on ADV 3.4% | [`eb07e80b3d…`](https://stellar.expert/explorer/testnet/tx/eb07e80b3d8c4d24c309f122a5591126185d571a76c0c14dd07fa43f20f3cd65) |
| GDP-linked note on 1000 XLM | `Label(SECOND)` | **53 XLM** on SECOND 4.3% | [`79032c4e3b…`](https://stellar.expert/explorer/testnet/tx/79032c4e3b3f63c448604799bd5fe2067865d3f17615927842ab669f5324f808) |
| Swap on the revision between the two notes | `FirstPrint`, `Label(SECOND)` | **9 XLM** on ADV 3.4% and SECOND 4.3% | [`293f2f2257…`](https://stellar.expert/explorer/testnet/tx/293f2f225720570cc39c7d6ab8491dc2f3ef16329613cedcd15f838908dbc5e5) |
| Our copy of [Stellar Hedge](docs/EXAMPLES.md#a-market-built-for-token-prices), another author's market, its code unchanged | `20263_FIRST_PRINT` | **NO** on 3.4 | [`66faef4088…`](https://stellar.expert/explorer/testnet/tx/66faef4088e531c3dcb736a278b3a8b1029348eebefb40c6fe30d6bb745c7792) |
| Our copy of [Stellar Hedge](docs/EXAMPLES.md#a-market-built-for-token-prices), another author's market, its code unchanged | `20263_SECOND` | **YES** on 4.3 | [`46b3a0a1ca…`](https://stellar.expert/explorer/testnet/tx/46b3a0a1cad259767a25c85f77701c4aa605038644fb1b048ffb94cc1de98831) |

That run was on 2026-12-25 02:46 UTC, with 79 transactions.

<!-- END generated:settled -->

### What was refused

The same run tried to cheat, and the network ran each of these calls for real:

<!-- BEGIN generated:refused -->

| Tried in that run | The contract's answer | Failed transaction |
|---|---|---|
| Re-propose Q3 ADV as 4.1%, signed by all three attestors | `LabelExists` | [`9026b56878…`](https://stellar.expert/explorer/testnet/tx/9026b56878e2ce6e7b163215894de4615a94c6812c1895cd347be5636ece285a) |
| Propose Q2 2026 SECOND with 1 of 3 signatures (threshold 2) | `ThresholdNotMet` | [`c39aea1b3b…`](https://stellar.expert/explorer/testnet/tx/c39aea1b3bafe35f7779c4e45f3c30b2580ecfcee2b322f2cf2cc6ca9d2f09ba) |
| Bet 50 XLM on NO in market #0, now that the first print is out | `BettingClosed` | [`ae10785866…`](https://stellar.expert/explorer/testnet/tx/ae107858668c349c1fd37cb148458bf56016b9c9a04bd46725259977c1d074f2) |
| The admin tries to void the first print of Q3 2026 | `NotDisputed` | [`9c03a15d52…`](https://stellar.expert/explorer/testnet/tx/9c03a15d52b81047522e8078b61ab5a80a6e8653be8c79010671dcf4c13a4023) |

<!-- END generated:refused -->

### Live markets

Market 0 opened two days before BEA's third estimate of Q3 2026. The [watcher's log](docs/LIVE_CAPTURE.md) shows how it goes. The other four opened on Dec 24, 2026, before the figures they ask about were out. Until the time in the table, **[anyone can bet on them](https://bilgin-kocak.github.io/first-print/#next)** from a browser. Each question has two markets, one on the first print and one on the estimate that follows. The two on growth may end in refunds, because [BEA's PDF is ending](#limitations-and-roadmap):

<!-- BEGIN generated:open -->

| # | Live market | On which version | Betting closes | Without a figure, refunds from | Outcome |
|---|---|---|---|---|---|
| 0 | Will BEA's third estimate of Q3 2026 real GDP growth be ≥ 4.3%? | `Label(THIRD)` | 2026-12-23 13:29 UTC | 2026-12-28 12:00 UTC | not settled |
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

- **Prediction markets** on official statistics, which [already write down](docs/EVIDENCE.md#the-rule-is-usually-a-sentence) which estimate counts.
- **Notes and swaps linked to growth or inflation.** [The note](docs/EXAMPLES.md#a-gdp-linked-note) and [the swap](docs/EXAMPLES.md#a-swap-on-the-revision) carry the version in their terms.
- **Parametric insurance.** A storm's pressure at landfall is estimated twice too.
- **Contracts with a price adjustment clause.** The US statistics agency tells their writers to [name the version](docs/EVIDENCE.md#the-rule-is-usually-a-sentence) of the price index they follow. First Print has no producer price series yet.
- **Tokenized funds** that need a trail from an agency's document to the value on chain. A fund of US inflation-protected bonds is [already a token on Stellar mainnet](docs/EVIDENCE.md#the-rule-is-usually-a-sentence).

The first other project to build on it is the author's own. [Fermata](https://github.com/bilgin-kocak/fermata-stellar) holds an AI agent's payment until there is proof of delivery, and its new contract asks First Print whether a figure that the agent bought is right. In a test on testnet, the question was the second estimate of Q3 2026. The answer 4.3% [paid the vendor](https://stellar.expert/explorer/testnet/tx/d3316a6c42367df10419456e07d0d65244cf0dc4870ad89fa9009fcdc7cb1d3e), and the outdated 3.4% [refunded the agent](https://stellar.expert/explorer/testnet/tx/c0c6781dc1e83f79cd5a1de94cd6b3d0e1a1842bf1b988738e8c5f95f4a2c3f5). The contract's code isn't in Fermata's repository yet.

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
