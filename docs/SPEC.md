# First Print — Build Prompt (Claude Code + Codex)

> The brief this project started from on Dec 20, 2026. Only a few dates and times in it were corrected later. What was built instead or in addition is in [PLAN.md §3](PLAN.md#3-spec-clarifications-adopted), and how the code is put together in [ARCHITECTURE.md](ARCHITECTURE.md).

**Hackathon:** Stellar Hacks: Full Orbit (DoraHacks)
**Deadline:** Dec 29, 2026, 23:00 Istanbul time (20:00 UTC). Plan to submit on Dec 28.
**Pitch:** *When reality gets revised, which version should your smart contract believe?*

---

## 0. How to use this file

1. Create a **new, empty** GitHub repo `first-print` today. Only work done Dec 14–29 is scored, so don't copy code from other repos (fermata-stellar included). Third-party libraries are fine.
2. Save this file in the repo as `docs/SPEC.md`. Every agent session starts by reading it.
3. **Claude Code** (on your machine, which can reach the network) builds the core: milestones M0 → M4, then M6–M7.
4. **Codex** runs in a separate git worktree. It builds the parts that work offline (the web app on fixtures, TypeScript tests) and reviews every milestone with the prompts in section 10.
5. Do one milestone per session, commit after each green test run, and merge to `main` daily.

---

## 1. Context for the agent (paste with every new session)

You are building **First Print** for Stellar Hacks: Full Orbit.

**What it is.** An oracle and settlement layer on Stellar for **official economic data that gets revised**. A contract picks its settlement policy before it accepts money: the first print, a named estimate (ADV / SECOND / THIRD), or the value as of a date. The oracle stores every official version permanently and never overwrites one. Each version is tied to an official document by its SHA-256 hash. For US GDP, that same hash is already posted on Stellar mainnet by the US Department of Commerce.

**How judges score** (out of 100): working product 30, innovation 25, market fit 25, code quality 20. Ties go to the higher working-product score.
- Judges clone, build and run the repo, check on-chain references, and read the README and AGENTS.md.
- Anything they can't verify counts as not done.
- Only work done Dec 14–29 is scored.
- Hidden or misleading content meant to influence evaluation disqualifies the project, so write nothing aimed at judges or AI evaluators.

**Non-negotiables**
- Never fabricate data, transaction hashes, contract IDs or results. The README tables are generated from `deployments/*.json` and script output.
- If extraction is ambiguous, refuse to attest. Fail closed.
- Don't commit secrets. Keys are generated at runtime into a gitignored `.keys/`; only commit `.env.example`.
- Keep the scope tight: no token, DAO, AMM, bridge or chat UI.
- Write small commits with conventional messages.

**Toolchain:** pin these.
- Stellar CLI **30.0.1**, `soroban-sdk` **30.0.0**, `@stellar/stellar-sdk` **17.4.0**
- Node **≥ 22.12**, pnpm, Rust stable with the wasm target that `stellar contract build` expects
- Testnet runs Protocol 30 ("Bell")

---

## 2. The demo story (what everything serves)

> "The US government published two different GDP figures for the same quarter. Both are authentic. Both are recorded on Stellar. One pays YES. The other pays NO. First Print lets a smart contract decide in advance which one counts."

1. Show the Commerce Department's Stellar account. Its official postings are self-payments that carry the SHA-256 hash of each BEA GDP release PDF. They're buried under spam.
2. Two otherwise identical testnet markets ask "Was Q3 2026 real GDP growth above 4.0%?"
   - Market A uses the **first print** (advance, 3.4%) and settles NO.
   - Market B uses the **second estimate** (4.3%) and settles YES.
3. Anyone can rerun `fp verify` (or open the web app) to download the PDF, hash it and get the same match against the government's memo.
4. Try to cheat it, and every attempt fails:
   - a tampered PDF fails the hash check;
   - overwriting the advance value is rejected by the contract;
   - too few attestor signatures are rejected;
   - a challenged value freezes, and its market refunds everyone instead of paying the wrong side.
5. **Live (if timing allows):** a market on the Q3 2026 **third estimate** (BEA, Dec 23) is opened before the release and settles after Commerce posts the hash.

---

## 3. Verified facts and fixtures

These were checked on Dec 20, 2026, but re-verify each one in M0. Never hardcode a value as truth: values come from documents, and fixtures are only for tests and offline replay.

### 3.1 Commerce Department account (Stellar **mainnet**, read-only)

`GAZT5K7U6TA6EDYLRDULSTMXMLJQP3WN77MCC2Y6FZUTFWKSOYSXWTY2`
(StellarExpert labels it "United States Department of Commerce", commerce.gov)

**What counts as an official posting:**
- The transaction's source is this account.
- It's a payment from this account **to itself**.
- Its memo type is **MEMO_HASH**, and the memo equals the SHA-256 of the BEA release PDF.

Everything else on the account is spam and must be ignored: tiny payments from other accounts with text memos such as "FREE MINER…" or "Stake AVLX…".

Known official postings (memo decoded from base64 to hex):

| Posted (UTC) | Memo = SHA-256 of PDF (hex) | Likely release (verify by hash) |
|---|---|---|
| 2025-08-28 13:02:45 | `c70972a12908b73c2407d9cc6842ba2a02203a690f3090cd29f30c45f0cfd93d` | Q2 2025 Second, `gdp2q25-2nd.pdf`. Tx `89e4d300d237db6b67c510f71c8cd2f690868806a6b40a40a5a9755f4954144a`, ledger 58670266. Commerce's press release states this exact hash. |
| 2026-06-25 16:18:37 | `24194657c9036e5e1ed056f2ff3c523db1273a2dd789ec1b53b1d84164bc199e` | Q1 2026 Third |
| 2026-07-30 20:19:04 | `f2938d344ed8b658cb4bd349016db8ef8b8c85c7b69708f68a14fce713c098fd` | Q2 2026 Advance |
| 2026-08-26 15:53:34 | `f2c083bb3d68f307808dfc8b4b7f4a298f119315a8efb6a0ea6902b9655b23fe` | Q2 2026 Second |
| 2026-09-30 21:44:37 | `2f07c1f39a3f79329e8d7f81fa58580426791c7ce7bd49307f0fc8c79c79192d` | Q2 2026 Third |
| 2026-10-29 15:51:03 | `8e62214df875053d3a167b11affdcac2edd2113ce585dea136c1fdd524889574` | **Q3 2026 Advance** |
| 2026-11-25 16:54:50 | `b7531a27785dab20a2632d1a029e25dc9b75c5e0ea5472ee16fa52a22ce9c4bf` | **Q3 2026 Second** |

StellarExpert counts 17 payments on the account, so there are more postings between Sep 2025 and May 2026. Backfill them where you can.

**Data sources:**
- SDF's Horizon returned 404 for the Aug 2025 transaction, so its history is limited. Use Horizon for recent postings.
- For older postings, fall back to StellarExpert (a manual cross-check) and the committed fixtures. Don't block on old postings.

### 3.2 BEA headline values (from BEA's release pages; confirm by extraction)

| Quarter | ADV | SECOND | THIRD |
|---|---|---|---|
| Q3 2026 | 3.4% (Oct 29, 2026) | 4.3% (Nov 25, 2026) | **scheduled Dec 23, 2026, 08:30 ET (BEA 26-46)** |
| Q2 2026 | 1.5% | 1.5% | 2.2% |
| Q1 2026 | 2.0% | 1.6% | 2.1% |

- **Bonus demo if the Q1 2026 postings verify:** "Q1 2026 growth ≥ 2.0%?" flips YES → NO → YES across three government-anchored versions.
- **PDF URLs seen:**
  - `https://www.bea.gov/sites/default/files/2026-11/gdp3q26-2nd.pdf`
  - `https://www.bea.gov/sites/default/files/2025-08/gdp2q25-2nd.pdf`
- **Likely, but discover from the release page if a guess 404s:**
  - `.../2026-10/gdp3q26-adv.pdf`
  - `.../2026-12/gdp3q26-3rd.pdf`
- BEA PDFs are US government works, so committing the fixture PDFs is fine. Record the source URL and retrieval time for each.

### 3.3 Live event timing

- BEA releases at 08:30 ET on Dec 23, which is 13:30 UTC (16:30 Istanbul).
- Across Commerce's 15 postings (Aug 2025 to Nov 2026), the hash appeared **0.5–28.5 hours after the release**, so expect it between roughly 14:00 UTC on Dec 23 and 18:00 UTC on Dec 24.
- Not guaranteed: check BEA's schedule on Dec 22, because releases can slip. The demo must work without the live event.

### 3.4 Optional labor-data series (labeled attested-only: no government hash exists)

June 2025 nonfarm payroll change went from +147K (Jul 3, 2025) to +14K (Aug 1) to −13K (Sep 5) to −20K (benchmark, Feb 11, 2026).
- Source: ALFRED versions of PAYEMS, or archived BLS Employment Situation PDFs.
- This series must be shown as **attested-only** in both the UI and the README.

---

## 4. Architecture

```
first-print/
  contracts/
    oracle/            Soroban: version registry, policies, challenges
    market/            Soroban: binary pari-mutuel demo market (consumer of the oracle)
  crates/
    fp-types/          shared #[contracttype]s (Policy, Resolution, …) used by both contracts
  packages/
    core/              TS: types, canonical claim encoding, policy mirror, constants
    bindings/          generated TS clients (stellar contract bindings typescript)
  apps/
    watcher/           TS: scan Commerce postings → fetch PDF → hash match → extract → attest → propose; `watch` mode
    cli/               TS `fp`: verify | scan | propose | markets | settle | claim
    web/               Vite + React + TS, read-only explorer + verify-in-browser
  fixtures/
    commerce/postings.json    official postings (and a sample of spam for filter tests)
    bea/*.pdf + index.json    url, retrieved_at, sha256, memo_tx, period, label, expected_value
    vectors/claims.json       golden vectors for canonical bytes, hashes and signatures
  scripts/             setup-testnet, deploy, demo, demo-local, verify-fixtures
  deployments/         testnet.json (written by scripts, never by hand)
  docs/                SPEC.md, TRUST_MODEL.md, DEMO.md
  AGENTS.md  CLAUDE.md  README.md
```

**Networks:** Commerce postings are read from **mainnet** (Horizon). Contracts are deployed to **testnet**. Keep them separate with `READ_NETWORK=pubnet` and `WRITE_NETWORK=testnet`.

**Betting asset:** testnet XLM through the native Stellar Asset Contract. Get its ID with `stellar contract id asset --asset native --network testnet`. It needs no faucet captcha or trustline.

---

## 5. Contract specifications

### 5.1 `oracle`

**Types** (in `fp-types`):

```rust
enum Tier { GovAnchored, AttestedOnly }
enum Status { Proposed, Final, Disputed, Voided }     // Final = Proposed && now >= finalizes_at (computed)
struct Anchor { tier: Tier, tx_hash: BytesN<32>, ledger: u32, posted_at: u64 } // zeros for AttestedOnly
struct VintageInput {
  label: Symbol,            // ADV | SECOND | THIRD | INITIAL | UPDATED | FIRST | REV1 | REV2 | BENCH
  value: i128,              // scaled integer: 4.3% at scale 1 -> 43; -13K jobs at scale 0 -> -13
  released_at: u64,         // official release time (unix seconds)
  doc_sha256: BytesN<32>,
  anchor: Anchor,
  extractor: BytesN<32>,    // sha256 of the extractor id string, e.g. "bea-gdp-headline/1"
}
struct Vintage { input: VintageInput, proposed_at: u64, finalizes_at: u64, status: Status }
enum Policy { FirstPrint, Label(Symbol), AsOf(u64) }
enum Resolution { Ready(i128, Symbol, u64), Pending, Unavailable } // value, label, released_at
struct AttestorSig { index: u32, sig: BytesN<64> }
```

**Series:**
- Each series is registered by the admin with a unit, a scale and an **ordered** list of labels. Examples:
  - `US_REAL_GDP_SAAR`: pct, scale 1, labels [ADV, SECOND, THIRD]
  - `US_PAYEMS_CHG`: thousands, scale 0, labels [FIRST, REV1, REV2, BENCH]
- `period` is a `u32`: `YYYYQ` for quarterly series (Q3 2026 = `20263`) and `YYYYMM` for monthly ones (June 2025 = `202506`).

**Functions:**
- `__constructor(admin, attestors: Vec<BytesN<32>>, threshold: u32, challenge_window: u64, bond_token: Address, bond_amount: i128)`
- `register_series(series: Symbol, unit: Symbol, scale: u32, labels: Vec<Symbol>)`: admin only.
- `propose(series, period, v: VintageInput, sigs: Vec<AttestorSig>)`: **anyone can submit.** It checks, in order:
  1. The series is registered and the label is in its list.
  2. **Label order:** the label must be the next one in the series' order. Exceptions: re-proposing a label whose previous record was voided, or proceeding past a label the admin skipped.
  3. Release times keep going up: `released_at` ≤ now, and greater than the previous non-voided version's.
  4. For `GovAnchored`, `anchor.posted_at` ≥ `released_at`.
  5. `doc_sha256` isn't already used for this (series, period).
  6. At least `threshold` distinct, valid attestor signatures over the canonical claim (§5.3).

  Then it stores `Proposed` with `finalizes_at = now + challenge_window` and emits `proposed`.
- `skip_label(series, period, label)`: admin only, for cancelled releases (BEA cancelled the Q3 2025 advance estimate). Emits `skipped`.
- `challenge(challenger, series, period, label, reason: BytesN<32>)`:
  - requires the challenger's authorization and must happen inside the window;
  - takes the bond and moves the status to `Disputed`;
  - emits `challenged`.
- `resolve_dispute(series, period, label, keep: bool)`: admin only, documented as a centralization point on the roadmap.
  - `keep=true` makes the version `Final` and sends the bond to the admin.
  - `keep=false` makes it `Voided` and refunds the bond.
  - Emits `dispute_resolved`.
- `set_attestors(attestors, threshold)`: admin only. Emits.
- **Read functions:** `series(id)`, `vintages(series, period) -> Vec<Vintage>` (status computed), `resolve(series, period, policy) -> Resolution`, `attestors()`.
- There is **no update or delete function.** A revision is always a new version.

**Policy semantics:** "non-voided" ignores voided versions.

| Policy | Ready when | Pending when |
|---|---|---|
| `FirstPrint` | The first non-voided version in label order is `Final` | It is `Proposed`, `Disputed`, or doesn't exist yet |
| `Label(l)` | The non-voided version with label `l` is `Final` | Otherwise |
| `AsOf(t)` | Every non-voided version with `released_at` ≤ t is `Final`; returns the latest of them | Any of them is `Proposed` or `Disputed`, or none exists yet |

- `Unavailable` means the data can never resolve. Return it only when the admin skipped the label that the policy requires. Markets treat `Pending` past their deadline as void.

**Errors** (one test for each): `NotAdmin`, `SeriesUnknown`, `LabelNotAllowed`, `LabelOutOfOrder`, `LabelExists`, `ReleaseNotMonotonic`, `ReleaseInFuture`, `AnchorBeforeRelease`, `DuplicateDocHash`, `ThresholdNotMet`, `DuplicateSigner`, `ChallengeWindowClosed`, `NotDisputed`, `AlreadyFinal`. A bad signature makes `ed25519_verify` trap instead of returning an error, so test that the call fails.

**Events:** `proposed`, `skipped`, `challenged`, `dispute_resolved`, `attestors_set`. Use short topics and include series, period and label.

**Storage:**
- Persistent entries keyed by `(series, period)` hold the list of versions; series configs are persistent too.
- Extend TTL on every write, and on reads inside `resolve`.
- Bump the instance TTL in every call.

### 5.2 `market` (pari-mutuel demo consumer)

```rust
enum Side { Yes, No }   enum Cmp { Gt, Gte, Lt, Lte }   enum State { Open, Resolved(Side), Void }
struct Terms { oracle: Address, series: Symbol, period: u32, policy: Policy, cmp: Cmp,
               threshold: i128, token: Address, betting_closes_at: u64, resolve_by: u64, question: String }
```
- `create(creator, terms) -> u64`: requires the creator's authorization. The threshold's scale must equal the series' scale (cross-check with the oracle). Emits `created`.
- `bet(user, id, side, amount)`: requires the user's authorization and `now < betting_closes_at`. Moves the token into the contract. Emits `bet`.
- `settle(id)`: anyone can call it once `now ≥ betting_closes_at`. It calls `oracle.resolve`:
  - `Ready` resolves the market by `value cmp threshold`; if the winning pool is 0, the market is void instead.
  - `Unavailable` makes the market void.
  - `Pending` makes it void if `now ≥ resolve_by`; otherwise settle returns the error `NotReady`.
  - Emits `settled`.
- `claim(user, id) -> i128`:
  - Winners get `stake × (yes_pool + no_pool) / winning_pool`, rounded down.
  - A void market refunds every stake.
  - Each user can claim once. Emits `claimed`.
- **Read functions:** `market(id)`, `position(id, user)`.
- **Property tests:** the total paid out never exceeds the pool, refunds are exact, and claims are idempotent.

### 5.3 Canonical claim (attestor signatures)

All integers are big-endian. Strings are written as `u8 length ‖ ASCII bytes`.

```
"FIRST_PRINT_CLAIM_V1" ‖ network_id (32 = sha256(passphrase), env.ledger().network_id())
‖ oracle contract strkey (56 ASCII "C…") ‖ series ‖ period u32 ‖ label ‖ value i128 (16)
‖ released_at u64 ‖ doc_sha256 (32) ‖ tier u8 (0 gov, 1 attested) ‖ anchor_tx (32)
‖ anchor_ledger u32 ‖ anchor_posted_at u64 ‖ extractor (32)
message = sha256(bytes);  signature = Ed25519(message)  → verified with env.crypto().ed25519_verify
```
- Produce golden vectors (`fixtures/vectors/claims.json`) from fixed test keys.
- Rust and TypeScript must both reproduce the same bytes, hash and signature exactly.

---

## 6. Off-chain specifications

### 6.1 `packages/core`
- Canonical encoder, policy mirror (same results as the contract), types, and constants (Commerce account, series, labels).
- Vitest tests against the golden vectors.

### 6.2 `apps/watcher`
- **`scan`:** Horizon mainnet `GET /accounts/{acct}/transactions?order=desc`, paginated. Keep only official postings (§3.1) and write normalized JSON.
- **`match`:**
  - Map the posting date to a BEA release using `fixtures/bea/index.json`, or discover it from the release page.
  - Download the PDF, compute its SHA-256 and compare it with the memo.
  - Store the PDF and its metadata.
- **`extract`:**
  - Text extraction with a pinned `pdfjs-dist`. Normalize whitespace and hyphenation.
  - Headline regex: `Real gross domestic product \(GDP\) (increased|decreased) at an annual rate of (\d+\.\d) percent in the (first|second|third|fourth) quarter of (\d{4})`.
  - Take the label from the title: Advance → ADV, Second → SECOND, Third → THIRD, Initial → INITIAL, Updated → UPDATED.
  - Encode the value at scale 1 with its sign.
  - Unknown title, no match or multiple matches → **refuse**.
- **`attest`:** sign the canonical claim with N local Ed25519 keys from `.keys/attestor-*.json`, created by the setup script.
  - Testnet only. Document that one operator runs all keys in this version.
- **`propose`:** submit through the generated bindings and print the explorer link.
- **`watch`:**
  - Stream (`cursor=now`) or poll every 60 s.
  - On a new official posting, run match → extract → attest → propose.
  - Log every step with timestamps.

### 6.3 `apps/cli` (`fp`)
- `fp verify <commerce-tx-hash | posting-date>` is an independent check that anyone can run:
  - fetch the memo from Horizon and the PDF from BEA (or the fixture);
  - hash and extract;
  - compare with the oracle's stored version on testnet;
  - print a ✅/❌ table and exit with 0 or 1.
- Also: `fp scan`, `fp markets`, `fp settle <id>`, `fp claim <id>`.

### 6.4 `apps/web` (read-only, no wallet in v1)
- **Series timeline:** for example Q3 2026 ADV 3.4 → SECOND 4.3 → THIRD (pending). Each version card shows:
  - value, release time and status;
  - the document hash and a link to the Commerce transaction on StellarExpert;
  - a link to the oracle transaction;
  - a **"Verify in your browser"** button. It loads the fixture PDF, hashes it with `crypto.subtle`, fetches the memo from Horizon mainnet and shows the match.
- **Markets:** a card for each market with its policy badge, pools, outcome and links to the settle and claim transactions.
- **Tamper panel:** drop in any PDF and see its hash fail to match.
- **Configuration:** contract IDs come from `deployments/testnet.json`, with RPC and Horizon URLs from env vars.
- Deploy it as a static site.

---

## 7. Engineering rules

- **Tests first for every error path.** Use `soroban-sdk` testutils to move ledger time. Add `proptest` for payouts and policy invariants, and a fuzz target following Stellar's fuzzing guide.
- **CI** (GitHub Actions):
  - `cargo fmt --check`, clippy, `cargo test`;
  - contract build;
  - `pnpm lint`, `pnpm test`;
  - `pnpm verify:fixtures` (offline);
  - optionally, the local-network end-to-end test through `stellar container start local`.
- **Demo windows:** demo deployments use a short challenge window (20–30 s). The production default is 24 h and is documented.
- **Testnet resets.** Testnet is reset periodically, so the scripts redeploy from scratch every time.
- **README tables** are generated by `scripts/` from `deployments/testnet.json` and demo output. Nothing is written by hand.

---

## 8. Milestones and definitions of done

| # | When | Owner | Scope | Done when |
|---|---|---|---|---|
| M0 | Dec 20–21 | Claude Code | Spike and fixtures: scan Commerce postings, download the Q3 2026 ADV and SECOND PDFs (plus any others that match), hash-match the memos, build the extractor, commit fixtures | `pnpm verify:fixtures` prints ✅ for at least Oct 29 and Nov 25, with 3.4 and 4.3 extracted |
| M1 | Dec 21 | Claude Code | Oracle contract, `fp-types`, golden vectors, TS↔Rust match | All error-path tests pass, vectors match, the wasm builds |
| M2 | Dec 22 | Claude Code | Market contract and testnet deploy script; open the **live THIRD market before Dec 23 13:30 UTC** ("Will BEA's third estimate of Q3 2026 real GDP growth be ≥ 4.3%?", Label THIRD, betting closes 13:29 UTC, `resolve_by` Dec 28 12:00 UTC) with two small bets | Contract IDs and market transaction hashes are in `deployments/testnet.json` |
| M3 | Dec 23 | Claude Code | Watcher and `fp verify`; propose Q3 ADV and SECOND (and Q1/Q2 if verified); run `watch` from 13:30 UTC; capture the THIRD estimate when it's posted, then settle the live market | Versions on testnet, `fp verify` passes, the live capture is done or documented as "not posted yet" |
| M4 | Dec 24 | Claude Code | `pnpm demo`, one command for the whole story in §2, including every tamper case, ending with a summary table of explorer links | It works from a fresh clone with only Rust, the Stellar CLI and Node |
| M5 | Dec 22–25 | Codex | Web app on fixtures and testnet; static deploy | Build passes, live URL, screenshots |
| M6 | Dec 26 | Both | Property and fuzz tests, CI, cost report, optional labor-data series (attested-only) | CI passes |
| M7 | Dec 27–28 | Both | README, AGENTS.md, TRUST_MODEL.md, DEMO.md; judge rehearsal from a fresh clone; optional video | Codex's judge simulation reports no blocking problems |
| — | Dec 29 | — | Buffer. Submit by 23:00 Istanbul time | — |

---

## 9. Kickoff prompts for Claude Code

**First session (M0):**
```
Read docs/SPEC.md completely. Do milestone M0 only.
Before coding, list every assumption in SPEC §3 you need to verify and verify it (network access is allowed):
Commerce postings on Horizon mainnet, BEA PDF URLs, SHA-256 matches, headline values.
If anything contradicts the SPEC, stop and tell me instead of working around it.
Set up the pnpm workspace and Cargo workspace skeleton from SPEC §4, but implement only what M0 needs.
Commit in small steps. Finish by running `pnpm verify:fixtures` and report: what you verified (with the hashes),
files created, the exact commands to reproduce, and open questions.
```

**Every later milestone:**
```
Read docs/SPEC.md and AGENTS.md. Implement milestone M<N> exactly as specified in §5–§8.
Write tests for every error path before the implementation. Don't touch apps/web (Codex owns it).
Run the full test suite before each commit. Never invent transaction hashes, contract IDs or data values.
When done, report: what changed, test results, commands to reproduce, deviations from the SPEC and why.
```

**Dec 23 live session:**
```
Run the watcher in watch mode against the Commerce account from 13:30 UTC. When an official posting appears:
match it to BEA's Q3 2026 third-estimate PDF, verify the hash, extract, attest, and propose to the testnet oracle.
After the challenge window, settle the live THIRD market and claim. Log every step with timestamps and explorer links
into docs/LIVE_CAPTURE.md. If the posting doesn't appear by Dec 29, 18:30 UTC, record that honestly and stop.
```

---

## 10. Codex prompts

**Building the web app in parallel** (separate worktree: `git worktree add ../fp-web feat/web`):
```
Read docs/SPEC.md §2, §3, §6.4. Build apps/web (Vite + React + TS) as a read-only explorer.
Use fixtures/ and packages/core only; read testnet contract state through RPC env vars; no wallet, no writes.
Implement: series timeline, version cards with "Verify in your browser" (crypto.subtle SHA-256 vs. the memo fetched
from Horizon mainnet), markets view, tamper panel. Add component tests. Done = `pnpm --filter web build` passes
and screenshots of each page are in docs/screenshots/.
```

**Reviewing each milestone:**
```
Review branch <X> against docs/SPEC.md §5–§8. Check: require_auth on every state-changing path; signature domain
separation (network id, contract id, prefix); append-only guarantees and label ordering; i128 overflow and rounding in
payouts; TTL handling; events; fail-closed extraction; secrets in the repo; any value, tx hash or claim in docs that
the code and scripts don't produce. Output findings ranked by severity with file:line and the smallest fix. Don't
rewrite working code for style.
```

**Judge simulation (M7):**
```
Clone the repo into a fresh temporary directory. Follow AGENTS.md only, as a hackathon judge would.
Install, build, run the tests and run the demo. Report every failing command, missing prerequisite, unclear step,
slow step, and every README claim you couldn't verify from the chain or the code.
```

---

## 11. README.md and AGENTS.md requirements

**README.md, in this order:**
1. One-line pitch, plus the question: *when reality gets revised, which version should your smart contract believe?*
2. **The problem** in numbers: Q3 2026 GDP 3.4% → 4.3%, the same official agency for both, and opposite answers to the same contract question.
3. **Why Stellar:** Commerce already posts release hashes on Stellar mainnet, and First Print makes them usable in settlement.
   - Chainlink and Pyth distribute the latest values on some chains. First Print adds version-aware settlement policies, evidence tied to the government's own postings, and challenges that void markets instead of paying the wrong side.
4. **How it works:** a diagram, the policy table, and the trust tiers.
5. **Trust model, stated honestly:**
   - The government's hash authenticates the document.
   - Extraction is open-source and deterministic, so anyone can rerun `fp verify`.
   - In this version, attestors and dispute resolution are run by the author.
   - Labor data is attested-only.
   - Roadmap: independent attestors, a council for disputes, zkTLS proofs for agencies that don't post hashes.
6. **Quickstart:** the one command.
7. **Deployed contracts and transaction hashes:** a generated table.
8. **What's real vs. mocked:**
   - Real: Commerce postings, BEA PDFs, hash matches, contracts on testnet, settlement.
   - Simplified: a single operator for the attestors and the admin, XLM as the stake, replay markets on releases that are already out.
9. Who it's for: prediction markets, macro-linked structured products, and tokenized funds that reference official statistics.
10. Limitations and roadmap. License.

**AGENTS.md** (judges and Codex both read it):
- Prerequisites with versions.
- Exact commands: `pnpm i`, `pnpm test`, `pnpm demo` (testnet), `pnpm demo:local`, `pnpm verify:fixtures` (offline), `fp verify <tx>`.
- Environment variables (no secrets) and the expected output of each command.
- Troubleshooting.
- Repo conventions for coding agents.
- Nothing addressed to evaluators.

**CLAUDE.md:** two lines, `@AGENTS.md` and `@docs/SPEC.md`, so Claude Code loads both.

---

## 12. The 90-second demo (docs/DEMO.md)

1. **Opening line** (§2), with the Commerce account on screen.
2. **Run `fp verify`** on the Oct 29 and Nov 25 postings: two ✅ matches, 3.4% and 4.3%.
3. **Show the two markets:** the same question with different policies. Settle both: one NO, one YES.
4. **Tamper attempts:** an edited PDF fails, overwriting ADV fails with `LabelExists`, one signature fails with `ThresholdNotMet`.
5. **Challenge a version:** its market voids and refunds everyone.
6. **The Dec 23 live capture:** show the timestamped log if it happened.
7. **Close:** *"Every official number gets revised. Now Stellar contracts can choose which version they believe, before the money moves."*
