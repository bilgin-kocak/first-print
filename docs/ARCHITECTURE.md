# Architecture

How the code is put together, and which file holds which rule. Whom you have to trust is in [TRUST_MODEL.md](TRUST_MODEL.md), what each contract offers is in [INTERFACE.md](INTERFACE.md), and why things are as they are is in the decisions (C-numbers) in [PLAN.md §3](PLAN.md#3-spec-clarifications-adopted).

## The parts

In TypeScript an arrow is an import. Between contracts it is a call on Stellar.

```mermaid
flowchart TB
  web["apps/web"] --> chain["packages/chain"]
  watcher["apps/watcher"] --> chain
  cli["apps/cli"] --> watcher
  scripts["scripts/"] --> watcher
  chain --> bindings["packages/bindings"]
  bindings -. "typed calls" .-> contracts
  subgraph contracts["contracts on Stellar"]
    market["contracts/market"] --> oracle["contracts/oracle"]
    witness["contracts/witness"] --> oracle
    feed["contracts/feed"] --> oracle
    aid["examples/aid"] --> oracle
    aid -. "or" .-> witness
    note["examples/note"] --> oracle
    swap["examples/swap"] --> oracle
    cover["examples/cover"] --> oracle
  end
```

Every TypeScript part also uses `packages/core`. The oracle, the market, the feed and the witness share `crates/fp-types`. The four examples know the oracle only through `examples/first_print.rs`, as a contract elsewhere would.

| Part | What it does |
|---|---|
| `crates/fp-types` | The types that our own contracts share, the bytes that attestors sign, and the answer to each policy. Pure functions, without storage or calls. |
| `crates/fp-testkit` | For tests only: fixed keys, signed claims, a check of how long storage is kept, and a second, independent answer to each policy to compare the oracle with |
| `contracts/oracle` | Checks a signed figure, stores it as a new version, and handles disputes |
| `contracts/market` | Yes/no markets that ask the oracle which side won |
| `contracts/witness` | The oracle's answers, but only those that GitHub has confirmed. A contract can name its address instead of the oracle's. |
| `contracts/feed` | One of the oracle's series in the shape of a price feed (SEP-40), for contracts that read prices |
| `examples/first_print.rs` | The oracle's interface in one file, for contracts elsewhere to copy |
| `examples/ask.mjs` | The same question from JavaScript, with nothing but Stellar's SDK |
| `examples/aid`, `examples/note`, `examples/swap`, `examples/cover` | Four contracts that ask the oracle through that file |
| `packages/core` | The same rules in TypeScript, plus the filter for Commerce's postings and the readers for each kind of document. No network access, so it runs in Node.js and in a browser. |
| `packages/bindings` | A typed client for each contract, written by `pnpm gen:bindings` |
| `packages/chain` | Networks, keys, transactions and the deployment files, and the setup of contracts, markets, aid, notes, swaps and cover |
| `apps/watcher` | From a posting to a figure on the oracle, and the settlement of what waits for it |
| `apps/cli` | `fp`, and in it the independent check `fp verify` |
| `apps/web` | The explorer |
| `scripts/` | The programs behind `pnpm …`, listed in [scripts/README.md](../scripts/README.md) |

## From a document to a payment

Every step before the oracle can refuse, and a refusal ends there: nothing is proposed.

| Step | Where |
|---|---|
| 1. Find the official postings on mainnet: from the Commerce account, to itself, with a hash memo | `classifyTransaction` in [`packages/core/src/commerce.ts`](../packages/core/src/commerce.ts) |
| 2. Find the BEA document whose SHA-256 is the memo | `PdfMatcher` in [`apps/watcher/src/poll.ts`](../apps/watcher/src/poll.ts) |
| 3. Read the estimate's name, its release time and the figures | [`packages/core/src/extract.ts`](../packages/core/src/extract.ts) |
| 4. Read the posting again, and check that hash and times agree | `prepareGdp` in [`apps/watcher/src/pipeline.ts`](../apps/watcher/src/pipeline.ts) |
| 5. Sign the claim with each attestor key | [`apps/watcher/src/attest.ts`](../apps/watcher/src/attest.ts) |
| 6. Check the claim and store it as a new version | `propose` in [`contracts/oracle/src/lib.rs`](../contracts/oracle/src/lib.rs) |
| 7. Answer a policy | `resolve_policy` in [`crates/fp-types/src/lib.rs`](../crates/fp-types/src/lib.rs) |
| 8. Turn the answer into a payment | `outcome` and `payout` in [`contracts/market/src/lib.rs`](../contracts/market/src/lib.rs) |

## From a document to GitHub's signature

The witness asks for a second reading that needs none of our keys. It takes nothing from the first one but the address of the document.

| Step | Where |
|---|---|
| 1. Start the code at the commit that the contract names, on a machine of GitHub's | [`confirm.yml`](../.github/workflows/confirm.yml) calls [`witness.yml`](../.github/workflows/witness.yml) four times a day. Any other account may, with the file that [`packages/core/src/confirm-file.ts`](../packages/core/src/confirm-file.ts) writes |
| 2. Read each figure again from its document, or refuse | [`apps/watcher/src/derive.ts`](../apps/watcher/src/derive.ts) |
| 3. Compare it with the oracle's record, and have GitHub sign the hash of the claims that agree | [`apps/watcher/src/witness.ts`](../apps/watcher/src/witness.ts), started by [`scripts/witness.ts`](../scripts/witness.ts) |
| 4. Check the signature and what it says, and keep the claims | `confirm` in [`contracts/witness/src/lib.rs`](../contracts/witness/src/lib.rs), with [`rsa.rs`](../contracts/witness/src/rsa.rs) and [`token.rs`](../contracts/witness/src/token.rs) |
| 5. Pass on the oracle's answer if its record is one of those claims | `resolve` in the same file |

## The site

Two pages without a server: [`App.tsx`](../apps/web/src/App.tsx) tells the story, and [`More.tsx`](../apps/web/src/More.tsx) has the other uses and most of the real cases. [`links.ts`](../apps/web/src/links.ts) says which part is on which page. The figures and links come from committed files (`fixtures/`, `deployments/`), and everything a contract says is asked while the page is open.

| Step | Where |
|---|---|
| 1. Read the committed records and documents | [`apps/web/src/data.ts`](../apps/web/src/data.ts) |
| 2. Ask the contracts by simulated calls, without a signature or a fee | [`chain.ts`](../apps/web/src/chain.ts), kept under each question by [`readings.ts`](../apps/web/src/readings.ts) |
| 3. Turn an answer into an outcome: YES, NO, refund or wait | [`question.ts`](../apps/web/src/question.ts) |
| 4. Pair the markets on the same number | [`next.ts`](../apps/web/src/next.ts) for growth and jobs, [`weather.ts`](../apps/web/src/weather.ts) for New York's days |
| 5. Send what a visitor does, from [an account their browser made](../apps/web/src/test-account.ts) | [`both-ways.ts`](../apps/web/src/both-ways.ts) for one bet on two estimates of growth ([`headline.ts`](../apps/web/src/headline.ts)) or on two temperatures in Paris ([`paris.ts`](../apps/web/src/paris.ts)), [`heist.ts`](../apps/web/src/heist.ts) for the robbery, [`send-aid.ts`](../apps/web/src/send-aid.ts), [`open-market.ts`](../apps/web/src/open-market.ts), [`deeds.ts`](../apps/web/src/deeds.ts) and [`attack.ts`](../apps/web/src/attack.ts) |
| 6. Check what GitHub signed for two of the figures | [`signed.ts`](../apps/web/src/signed.ts), with [`job-token.ts`](../packages/core/src/job-token.ts) |
| 7. Say an error in words | [`trouble.ts`](../apps/web/src/trouble.ts) |

Each section of the pages is a component in [`apps/web/src/components`](../apps/web/src/components) with a stylesheet of its own. If one fails, a sentence stands in its place and the others stay.

## The states of a record

```mermaid
stateDiagram-v2
  direction LR
  [*] --> Proposed: propose
  Proposed --> Final: the challenge window ends
  Proposed --> Disputed: challenge, with a bond
  Disputed --> Final: the admin keeps it
  Disputed --> Voided: the admin voids it
```

No transaction makes a record `Final` when its window ends. `effective_status` works it out from the time whenever the record is read. A voided record stays where it is. The same estimate can then be proposed again, as a new record with the next `attempt` number, at most three times (C2).

## The claim that attestors sign

The bytes below, in this order. The signature is Ed25519 over their SHA-256. Integers are big-endian, and names are one length byte and their ASCII characters. It is the claim of [SPEC §5.3](SPEC.md) plus `attempt`, which keeps a signature over a voided record from being used again (C2, C13).

| Field | Bytes |
|---|---|
| `FIRST_PRINT_CLAIM_V1` | 20 |
| network ID | 32 |
| the oracle's address, as text | 56 |
| series | 1 + length |
| period | 4 |
| label | 1 + length |
| attempt | 4 |
| value | 16 |
| release time | 8 |
| the document's SHA-256 | 32 |
| tier: 0 government-anchored, 1 attested-only | 1 |
| Commerce's transaction, its ledger and its time | 32 + 4 + 8 |
| SHA-256 of the extractor's name | 32 |

## Rules that exist twice

The contracts decide. TypeScript works the same things out again, so that anyone can check an answer without trusting the contract that gave it. These files keep the two in step:

| Rule | In Rust | In TypeScript | What fails if they differ |
|---|---|---|---|
| The claim's bytes | `canonical_claim` | [`packages/core/src/claim.ts`](../packages/core/src/claim.ts) | Both test suites, on [`fixtures/vectors/claims.json`](../fixtures/vectors/claims.json) |
| The answer to a policy | `resolve_policy` | [`packages/core/src/policy.ts`](../packages/core/src/policy.ts) | Both test suites, on [`fixtures/vectors/policy.json`](../fixtures/vectors/policy.json), and `pnpm fp markets`, on the live oracle |
| What a market pays | `payout` | [`packages/chain/src/payout.ts`](../packages/chain/src/payout.ts) | The TypeScript tests, on the claims that the contract paid in the last `pnpm demo` |
| What a job token has to say | `check_token` | [`packages/core/src/job-token.ts`](../packages/core/src/job-token.ts) | Both test suites, on a real token of GitHub's in [`fixtures/vectors/job-token.json`](../fixtures/vectors/job-token.json) |
| The contracts' interfaces | the wasm | `packages/bindings` | `pnpm check:wasm`, in CI |

The types that other contracts need from `crates/fp-types` stand a second time in [`examples/first_print.rs`](../examples/first_print.rs), so that an author can copy one file and needs no crate of ours. `pnpm check:sdk` builds a contract on that file with every major version of the SDK since 22 and lets each build ask the oracle.

## What the contracts store

| Contract | Entry | Holds |
|---|---|---|
| oracle | `Config`, `Attestors` | The settings of the constructor, and the attestors' keys with their threshold |
| oracle | `Series(id)` | Unit, decimals and the ordered names of the estimates. Written once. |
| oracle | `Period(series, period)` | Every record of one period in the order it was proposed, and the skipped estimates |
| witness | `Config` | The oracle, the code and the account that count, and GitHub's keys |
| witness | `Needed(claim)`, `Others(claim)` | The run of that account that made this claim; and those of other accounts, at most 20 |
| market | `Config`, `NextId` | The oracle and the token, and the next market's number |
| market | `Market(id)`, `Position(id, user)` | Terms, pools and outcome; and one person's stakes |

Stellar archives an entry whose time has run out. A transaction that touches one with less than 30 days left extends it to about 120 (C11).

## Networks and records

Commerce's postings are read from Stellar's **mainnet**, from Horizon and, once they are about 13 months old, from the history archive. Nothing is ever written there. The contracts are on **testnet**. [`packages/chain/src/network.ts`](../packages/chain/src/network.ts) knows testnet and a local network to write to, and no other.

A script that sends a transaction writes it to a file in `deployments/`. The tables in the README and in `docs/`, and the site, are made from these files, so each number in them leads to a transaction.
