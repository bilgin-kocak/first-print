# First Print — Implementation Plan

Companion to [`SPEC.md`](SPEC.md). The spec says *what* to build. This file records what was checked before building, the decisions that fill gaps in the spec, and the order of work.
Written 2026-12-20. All times are **UTC** unless marked otherwise.

---

## 0. What was verified on Dec 20 (M0 pre-check)

Everything below was checked from this environment on 2026-12-20 with the command or URL noted. M0 re-derives the data with committed code (`pnpm scan`, `pnpm verify:fixtures`), so none of this is taken on trust.

| SPEC claim | Result | Evidence / note |
|---|---|---|
| §3.1 official-posting rule (source = account, self-payment, MEMO_HASH) | ✅ | Finds **15 postings**. The account's sequence numbers run 1–16 with no gap since its creation at ledger 58669805. The one other transaction it ever sent (seq 3) is a 15 XLM payment with no memo to an exchange, and the rule rejects it. |
| §3.1 the 7 postings in the table | ✅ all 7 | Same memo, time, tx hash and ledger. |
| §3.1 "more postings between Sep 2025 and May 2026" | ✅ 8 more | 2025-09-25, 2025-12-23, 2026-01-22, 02-20, 03-14, 04-10, 05-01, 05-29. |
| Memo = SHA-256 of the BEA PDF | ✅ for **14 of 15** | The exception is the Jan 22 2026 posting (Q3 2025 "Updated"): BEA's server dates the current file about 2 h *after* the posting, and its hash doesn't match the memo. That makes it a real fail-closed fixture. |
| §3.1 Horizon 404 for the Aug 2025 tx | ✅ | SDF Horizon keeps history only from ledger 59793121 (2025-11-11). Postings 1–2 come from SDF's public history archive (`history.stellar.org`), decoded with the XDR library. |
| §3.1 "StellarExpert counts 17 payments" | ⚠️ unverifiable | The StellarExpert account/tx API now returns HTTP 402 (x402 pay-per-request). Use StellarExpert for links only. The sequence-number argument above already shows the list is complete. |
| §3.2 headline values Q3/Q2/Q1 2026 | ✅ | 3.4 / 4.3; 1.5 / 1.5 / 2.2; 2.0 / 1.6 / 2.1, extracted with pdfjs-dist. |
| §3.2 bonus demo (Q1 2026 ≥ 2.0 flips YES → NO → YES) | ✅ | All three Q1 2026 PDFs match on-chain memos (May 1, May 29, Jun 25 postings). |
| §3.2 "BEA 26-46" for Dec 23 | ❌ | Q3 2026 ADV is BEA 26–45 and SECOND is BEA 26–50, so Dec 23 will be ≥ 26–51. The extractor parses the number from the PDF instead. |
| §3.2 `.../2026-10/gdp3q26-adv.pdf` | ✅ | `.../2026-12/gdp3q26-3rd.pdf` returns 404 until release, as expected. Discover it from the GDP page. |
| §3.3 Dec 23 08:30 ET (13:30 UTC) release | ✅ | BEA schedule, ICS file and `release_dates.json`; no slip notice. Re-check on Dec 22. |
| §3.3 "Commerce posts 3–9 h after release" | ❌ partly | True for Jun–Nov 2026 (3.4–9.2 h), but Jan–May 2026 ranged 0.9–28.5 h. **The watch window runs from Dec 23 13:30 to at least Dec 24 20:00.** |
| §3.4 June 2025 payrolls +147 / +14 / −13 / −20 | ✅ | ALFRED vintages (no API key) and BLS release text. bls.gov blocks automated clients. The fixtures are ALFRED's CSV vintages (see C18). |
| §1 toolchain pins exist | ✅ | CLI 30.0.1, soroban-sdk 30.0.0, stellar-sdk 17.4.0. Newer versions exist (30.1.0 / 30.1.0 / 17.5.0), so pin exactly. |
| §1 testnet on Protocol 30 | ✅ | RPC 30.0.1, protocol 30. Docs say no testnet reset is scheduled for the rest of 2026. |
| §4 native SAC on testnet | ✅ | `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`. Scripts still derive it at runtime. |
| SDK 30 APIs the design needs | ✅ | Spike passed 22 tests: constructor, multi-field enum variants, `ed25519_verify` (traps on a bad signature), `network_id`, contract strkey bytes, Symbol bytes via `SymbolStr`, `#[contractevent]`, TTL, cross-contract calls, SAC, proptest. Both contracts built with `stellar contract build`. |
| Hackathon rules (§1) | ✅ mostly | Confirmed from secondary sources (the DoraHacks page sits behind a bot challenge): 30/25/25/20 scoring, judges build and run and check on-chain refs, public repo + README + testnet/mainnet contract IDs or tx hashes required, video optional, no required tech, deadline **Dec 29 20:00 UTC**. Not found anywhere: a rule on AI tools or AGENTS.md. Please read the official rules page in a browser once. |

### Tooling facts that change how things are built
- `stellar contract build` is required. soroban-sdk 30 refuses a plain `cargo build --target wasm32v1-none`. Deploy the optimized `--out-dir` wasm.
- `soroban-sdk = "=30.0.0"` still lets the `soroban-sdk-macros`/`-spec`/`-meta` crates float to 30.1.0, so they are pinned with `cargo update --precise` and `Cargo.lock` is committed.
- `stellar contract bindings typescript` is deprecated and generates `@stellar/stellar-sdk ^16`. Use the JS SDK's `stellar-js generate --wasm …` with 17.4.0 pinned and TypeScript 5.9.3 (TS 7 breaks the generated tsconfig).
- pdfjs-dist 6.5.438 needs Node ≥ 22.13. It **detaches the input buffer**, so hash before parsing. It also splits `(GDP` and `) increased` into separate text items, so text items are joined with `""` and whitespace inside parentheses is removed.
- Every BEA PDF has two "(X Estimate)" strings: the title, and the next release in the "Next release" note. The label comes only from the page-1 title.
- Horizon SSE streams close after about 10 s here, so the watcher polls by cursor and uses SSE only as an extra.
- Horizon allows browser CORS. BEA PDFs do not, so the web app hashes committed fixture PDFs.
- BEA says the GDP release will be **HTML-only from January 2027**. This goes in the roadmap and limitations.

---

## 1. Calendar and critical path

| When (UTC) | Fixed point | Consequence |
|---|---|---|
| Sun Dec 20 | Plan + M0 start | |
| **Wed Dec 23 13:29** | Betting on the live THIRD market closes | Live oracle + market deployed, series registered, Q3 **ADV and SECOND proposed** (label order), live market created and bet on. Target: Tue Dec 22 18:00. |
| Wed Dec 23 13:30 | BEA releases the Q3 2026 third estimate | Pipeline ready |
| Dec 23 ~14:00 → Dec 24 ~20:00 | Commerce posting window (observed lag 0.5–28.5 h) | Watcher running the whole time |
| Mon Dec 28 12:00 | Live market `resolve_by` | The watcher settles and claims before this if the estimate is final, and at this time if it isn't: then the market voids, which is still a documented outcome |
| Mon Dec 28 | Planned submission | `stellar contract extend` on live entries the same day |
| **Tue Dec 29 20:00** | Hard deadline (23:00 Istanbul) | Buffer only |

| Day | Milestone | Output that must exist at end of day |
|---|---|---|
| Dec 20–21 | M0 | Workspace, fixtures (15 postings, PDFs, index), extractor, `pnpm verify:fixtures` ✅ |
| Dec 21 | M1 | fp-types + oracle with every error-path test; golden vectors identical in Rust and TS; wasm builds |
| Dec 22 | M2 + the M3 pieces the live oracle needs | Market contract; deploy script; live oracle with Q3 ADV + SECOND; live THIRD market with two bets; `deployments/testnet-live.json` |
| Dec 23–24 | M3 | `watch` from 13:30; `fp verify`; live capture in `docs/LIVE_CAPTURE.md` |
| Dec 24 | M4 | `pnpm demo` and `pnpm demo:local` from a fresh clone |
| Dec 22–25 | M5 | Web app (fixtures + testnet), static deploy |
| Dec 26 | M6 | proptest, fuzz target, CI, cost report, labor series (attested-only) |
| Dec 27–28 | M7 | README, AGENTS.md, TRUST_MODEL.md, DEMO.md; fresh-clone rehearsal; submit |

---

## 2. Open decisions for the repo owner

1. **Where the live testnet keys live from Dec 22 to Dec 28. Decided: GitHub Actions secrets (Dec 20).** One repository secret, `FP_MASTER_SEED` (32 random bytes as 64 hex), from which every role key is derived: `seed(role) = HMAC-SHA256(master, "first-print/v1/key/" + role)` for admin, attestor-0..2, bettor-yes, bettor-no and challenger. Testnet only. The owner sets the secret; this session cannot (its proxy refuses the GitHub Actions API), and it never sees the value.
   `.github/workflows/live.yml` runs when a push changes `ops/live/request.json` (`probe`, `bootstrap`, `status`; `watch` comes with M3). It builds the contracts with the pinned Stellar CLI, runs `pnpm live <action>`, and commits `deployments/testnet-live.json`, the run log and `ops/live/last-run.json` back to the branch, also on failure. Every step is idempotent, so a failed run is rerun rather than repaired by hand.
2. **Merging to `main`.** Scheduled workflows run only from the default branch, so the live workflow is push-triggered on the `claude/…` branch instead, and the 30.5 h watch window is covered by chained jobs of up to 6 h. Until told otherwise, work is pushed to that branch only.
3. **Who builds `apps/web` (M5).** The spec assigns it to Codex. If Codex isn't used, it is built here after M4.
4. **Repo visibility.** It must be public before submission (you said you'll handle it).

---

## 3. Spec clarifications adopted

These fill gaps or fix contradictions found in the design review. They change types or the claim bytes, so they are **frozen before the Dec 22 live deployment**. Each one is mirrored in TypeScript and documented in TRUST_MODEL.md.

| # | Area | Decision |
|---|---|---|
| C1 | Label order (§5.1 checks 2–3) | Checks use label **index** i. `LabelExists` if label i already has a non-voided record (checked first). `LabelOutOfOrder` if some j < i has neither a non-voided record nor a skip. Earlier labels may still be Proposed or Disputed. `released_at` must be greater than every non-voided earlier label and less than every non-voided later one. |
| C2 | Replay after a void (§5.1 check 5, §5.3) | `DuplicateDocHash` compares only against non-voided records. The canonical claim gains `attempt: u32` (number of voided records for that label) right after the label, so signatures over a voided claim can't be replayed. Re-proposals are capped at 3 per label. |
| C3 | FirstPrint | `FirstPrint` ≡ `Label(first non-skipped label)`. A voided first print gives **Pending**, not the next label, so a challenged first print refunds instead of paying on SECOND. All labels skipped → Unavailable. |
| C4 | Attestor config | Constructor and `set_attestors` require 1 ≤ threshold ≤ len ≤ 16 and unique keys. Signatures need strictly increasing indices (`DuplicateSigner`) and index < len (`UnknownAttestor`). New error `InvalidConfig`. |
| C5 | Admin errors | Admin functions use the stored admin's `require_auth()`, so a non-admin call fails with a host auth error rather than a contract error. `NotAdmin` is dropped; tests assert the auth failure. |
| C6 | Skips | Per-period storage is `PeriodState { vintages, skipped }` with a `period()` read. Skipping a label that has a record → `LabelExists`. Proposing a skipped label → `LabelSkipped`. `Label(l)` with l skipped → Unavailable. |
| C7 | Challenges | `Vintage.challenger: Option<Address>`. Errors: `VintageNotFound`, `AlreadyDisputed`, `AlreadyFinal` (stored Final), `ChallengeWindowClosed` (Proposed past its window). `keep=false` refunds the challenger. |
| C8 | AsOf(t) | Pending until `now ≥ t + as_of_grace`, a constructor parameter (production 48 h, demo ≈ one window), so a market can't settle before Commerce has posted. |
| C9 | Series | `register_series` is immutable (`SeriesExists`): labels non-empty, unique, ≤ 8; scale ≤ 18. |
| C10 | Anchor sanity | GovAnchored needs a non-zero tx hash, ledger > 0 and `released_at ≤ posted_at ≤ now`. AttestedOnly needs an all-zero anchor (`InvalidAnchor`). |
| C11 | TTL | Every write and every `resolve` extends entries and the instance to 120 days (threshold 30 days). Testnet's minimum persistent TTL is about 7 days, which would expire right at judging. Measured on the Dec 20 demo deployment (ledger 6356182): both instances and both wasm code entries live about 120 days, so no separate `extend-ttl` script is needed before judging. |
| C12 | Market | `Terms` gains `scale: u32`. The market `__constructor(oracle, token)` binds the official oracle and the native SAC (`InvalidTerms` otherwise). `create` checks `now < betting_closes_at ≤ resolve_by` and that the label belongs to the series (`ScaleMismatch`, `SeriesUnknown`, `LabelNotAllowed`). Further errors: `InvalidAmount`, `BettingClosed`, `AlreadySettled`, `NotReady`, `NotSettled`, `NothingToClaim`, `AlreadyClaimed`. `Ready` after `resolve_by` still resolves. The resolution is stored on the market for display. |
| C13 | Claim bytes (§5.3) | The 20-byte tag is written raw. Symbols are written as u8 length + ASCII, the strkey as 56 raw bytes, i128 as two's-complement big-endian. `attempt` follows the label. Golden vectors cover short and long symbols, negative values and both tiers. |
| C14 | Extraction (§6.2) | Label from the page-1 title only, anchored to the "N Quarter YYYY" next to it. Title quarter/year must equal the headline's. `released_at` comes from the "EMBARGOED UNTIL … 8:30 a.m. EST/EDT" line. The BEA release number is parsed, not assumed. Refuse on any ambiguity. |
| C15 | Scope | Q3 2025 INITIAL/UPDATED postings stay in fixtures and `fp verify` only. They are not proposed to the oracle (the GDP series labels are ADV/SECOND/THIRD). |
| C16 | Deployments | `deployments/testnet-live.json` (written once by `deploy --live`) and `deployments/testnet.json` (written by each demo run). The README tables are generated from both. |
| C17 | Live oracle window | Live oracle challenge window = **1 h** (production default stays 24 h, documented). Demo window = 30 s, as testnet ledgers close about every 5 s. |
| C18 | Payroll documents | The attested-only payroll versions use ALFRED's CSV vintages of PAYEMS (one per release date, starting May 2025), not FRASER PDFs: each vintage is exactly what was published that day, and the change is `level(June) − level(May)` in that file (extractor `alfred-payems-change/1`). The vintage dates confirm the labels: 2025-07-03 FIRST, 08-01 REV1, 09-05 REV2, 2026-02-11 BENCH; the vintages in between keep −13K. `released_at` is 08:30 New York time on the vintage date. `pnpm demo` proposes them, and since Dec 24 the live oracle holds them too. |
| C19 | Web writes (§6.4) | Decided Dec 24 by the repo owner: the explorer may send transactions, on testnet only. "Open the market" makes two throwaway accounts in the visitor's browser, funds them through friendbot, and runs create, bet, settle and claim on the selected deployment's market contract. Keys are never stored or shown. There is still no wallet, and `marketChain` refuses any network but testnet and local. |
| C20 | Second consumer | `examples/note`, a GDP-linked note, replaces the read-only coupon example. It is a contract that holds and pays money, so the demo shows the policy's effect on a second kind of product, not only on a market. The issuer funds the largest coupon in the constructor, `pay` is open to anyone and works once, and a cancelled or missing release pays the base rate after `fallback_at`. It lives in `examples/`, only `pnpm demo` issues it, and the oracle and market contracts are unchanged. |
| C21 | Release in HTML only | BEA announced that from January 2027 this release has no PDF. `bea-gdp-headline-html/1` (`packages/core/src/extract-html.ts`) reads the embargo line, title and body of BEA's web page and passes them through the PDF extractor's rules, with its own extractor ID so that a claim says which document was read. It gives the PDF's figures for all 16 fixture releases. The watcher doesn't use it: it isn't known what Commerce will hash, and the rule stays that a document is attested only if its SHA-256 equals the memo. |
| C22 | Web design (§6.4) | Decided Dec 24 at the repo owner's request: the explorer gets its own visual identity. It opens with both official figures side by side, the first print in red and the later one in blue, on either side of the threshold the question asks about. In answers red means NO and blue means YES, and yellow only ever means "waiting". Each SHA-256 is also drawn as a rosette (`apps/web/src/hash-print.ts`), so a match or a changed byte can be seen; the checks compare the hashes, never the drawings. The deployment picker is gone: the page shows the live deployment and the last demo run together, and `?deployment=testnet.json` narrows it to one file. The contract code on the page is read from `examples/note` at build time. Fonts are served from the repo: Public Sans and Source Code Pro, both under the SIL Open Font License. |
| C23 | Watch window (§9) | Extended on Dec 24 by the repo owner to Dec 29, 18:30 UTC. A [presidential order](https://www.whitehouse.gov/presidential-actions/2026/12/providing-for-the-closing-of-executive-departments-and-agencies-of-the-federal-government-on-december-24-2026/) closed federal offices on Dec 24, and they reopen on Monday, Dec 28, so the posting may come later than the 28.5 h seen so far. The window doesn't move the market's deadline: the watcher settles at the first moment the contract allows, on the final estimate or at `resolve_by` (Dec 28, 12:00 UTC) without it, which refunds both stakes. After a refund it keeps watching, so a later posting is still recorded in the oracle. |
| C24 | Cancelled estimate (amends C15) | `pnpm demo` replays Q3 2025, whose advance estimate BEA cancelled, on a series of its own: `US_GDP_2025Q3` with labels ADV, INITIAL, UPDATED. Labels are fixed at registration (C9), and the regular series has no INITIAL. The admin skips ADV, and the usual pipeline proposes `gdp3q25-ini.pdf` with Commerce's posting. `gdpSeries(label)` picks the series from the estimate BEA printed, so `fp verify` needs no extra option. The updated estimate is not proposed, because its file doesn't match the posted hash. The live oracle doesn't have this series. |
| C25 | Third consumer | `examples/swap` pays the difference between two policies' answers for one quarter. One published contract holds every swap, and `open(terms)` needs both signatures. A contract per swap, as with the note, was tried first and dropped: the second side would sign a constructor call, and that signature names the contract's address and arguments but not its code. Only `pnpm demo` deploys it. |
| C26 | Quoted evidence | `pnpm fetch:evidence` reads primary sources only (Kalshi's and Polymarket's APIs, the CFR on govinfo.gov, TreasuryDirect, FpML's list, ISDA's note, the feed's rounds on Ethereum) into `fixtures/`, each with its URL and time, and refuses one that no longer says what is quoted. The README and the explorer quote from those files. None of these parties use First Print, and both say so. |
| C27 | Price feed | `contracts/feed` shows one series through [SEP-40](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0040.md), so that contracts written for Reflector's feeds can settle on a named estimate without new code. The version is part of the asset's name: `20263_SECOND`, `20263_FIRST_PRINT`, and a bare `20263` through `price(asset, t)` only. An estimate has the same price at every 300 s tick from its release on, because consumers refuse a stale timestamp. No answer is ever a guess: anything but `Ready` gives `None`. The feed has no admin and can't be upgraded. It is tested with Stellar Hedge's published contracts (MIT), whose author isn't involved. We didn't rebuild them from source, so the README says "as published". |
| C28 | Cheating panel (§2.4, §6.4) | "Now try to cheat the contract" makes its attempts with the RPC's `simulateTransaction`: the deployed code on the latest ledger, with nothing sent. "Send it anyway" then puts a refusal on the ledger as a failed transaction, from an account the browser makes. Simulation gives a refused call no footprint, so it borrows the one of a read of the same entries, and the page calls it refused only if the network's reason is the simulation's. A simulation treats every address that would have to sign as having signed, so the admin attempt shows what a stolen admin key could do. The page has no such key: that card links the attempt that `pnpm demo` signed with its own admin's. Attestor signatures are checked for real, because the contract verifies those itself. The page shows an accepted call as accepted and a missing answer as no answer, and it gives a reason only next to the error that the reason explains. |
| C29 | A contract that a revision threw off | "In 2023 a revision threw off a live contract" is Ampleforth's token on Ethereum. The dates, targets and token amounts come from its contracts' event logs, read by `pnpm fetch:evidence feeds` from a public node, and the base year from BEA's release. The figures are shown as the contract divided them. Two of them, 120.551 and 109.195, weren't in the FRED archive's versions of the index that we checked, so the page doesn't say which month they were published for. The live oracle carries the index's quarterly change (C32), not its level. The oracle's test `two_months_as_of_one_day_are_on_one_scale` shows the same division with published figures. |
| C30 | The statistics agency's advice | The Bureau of Labor Statistics tells people who write price adjustment clauses to use the latest version as of a date they fix, or else to say whether first-published, interim or final data counts. Those are the oracle's three policies: `AsOf`, `FirstPrint` and `Label`. bls.gov refuses scripts, so the sentences were read in a web reader and stored with their URL and time in `fixtures/rules/bls-price-adjustment.json`; `pnpm fetch:evidence` doesn't refetch them. First Print has no producer price series, and the README says so. |
| C31 | How often the version decides | `pnpm fetch:evidence answers` compares every question that Kalshi has settled on US jobs and growth with the next two official estimates of the same number. What was paid comes from Kalshi's API and the estimates from ALFRED, the St. Louis Fed's archive of past versions. A report counts only once a later estimate has followed it. The script stops if a paid answer doesn't follow from the first official figure, except for the one quarter that was paid before any figure existed. Kalshi paid as its rules say, and both the README and the explorer say that. |
| C32 | A second figure behind the same hash | BEA states the change in PCE prices in the same document as real GDP growth, so one Commerce posting backs a claim for each: `US_REAL_GDP_SAAR` and `US_PCE_PRICES_SAAR`. The contract needed no change, because it refuses a document twice only within one series and period. The extractor takes the estimate, the quarter and the release time from the rules for growth, and refuses unless the PCE sentence stands in the document once, right after the sentence that names the same quarter. Q3 2025's initial and updated estimates are refused, because the series has no labels for them. The expected values in `fixtures/bea/sources.json` come from another source, ALFRED's versions of the series on each release day. The figure is the quarter's change at an annual rate. It is neither the 12-month rate that news reports quote nor the index level that Ampleforth used (C29). |
| C33 | Markets on figures that aren't out | `pnpm live next` opens four markets on the live deployment: jobs added in December 2026 and growth in Q4 2026, each question once on the first figure and once on the next estimate. Both markets of a pair close a minute before the first figure is out, so nobody bets on a known number. The release times come from the US government's own schedule (`fixtures/schedule/next.json`), and each side starts with 50 XLM of ours. In the week after each release, `due.yml` runs `pnpm live due` every hour. A jobs figure comes from ALFRED and is attested-only. A growth figure needs Commerce's hash and a BEA file that has it, and what Commerce will hash from January isn't known (C21). Without a record, a market refunds everyone a week after its release. Anyone can settle a market, so no stake depends on that job. The explorer's section `#next` takes bets of 10 test XLM. The payout comes weeks later, so the browser keeps the account it made in its local storage, and a link carries it to another device. We never bet there ourselves after the opening stakes, so anything beyond them is a visitor's. Kalshi's markets on the same two questions are in `fixtures/markets/kalshi-open-questions.json`: both rules name the first version only. |
| C34 | A figure that isn't economic | The oracle also holds `NHC_LANDFALL_MB`, a hurricane's central pressure at landfall, for one storm: Patricia, 2015. The US National Hurricane Center gave 920 mb in its bulletin that evening and 932 mb in its report months later. A bond of Mexico's paid by that figure (`fixtures/cases/mexico-storm-bond-2015.json`). Its terms named the final report, so it paid $50 million; by the bulletin it would have been $100 million. We only show the case: the bond had nothing to do with First Print. The new series took a registration and an extractor, and no contract change. It is attested-only, because the center posts no hash. A period is the center's own storm number: `EP202015` becomes 2015220. The report gives a date without an hour, so it counts as out at the end of that day (UTC). The extractor refuses a report whose text and table disagree. |
| C35 | A page to read once, with the records in folds | The explorer had grown to twelve full sections. It now answers in order: what happens (a live question), how often it matters, who needs it, what to bet on next, what a note pays, which versions are on record, how to attack them and how to call the oracle. "Who needs this" gives one real case for each kind of contract: a prediction market, a bond, storm insurance and a contract that follows an index. Everything on its cards is computed from `fixtures/`. The longer stories, the lists of markets, the other author's market, the jobs versions and the contract IDs moved into folds. A link to anything inside a fold opens it, and `#ask=SERIES/PERIOD` opens a question. Each period opens on the roundest threshold that its versions fall on both sides of, compared so that the answer changes most often. |
| C36 | A README to read once (§11) | The README had grown to ten thousand words, because every table and every story stood in it. It keeps SPEC §11's order and now holds what a reader needs to understand, run and check the project: the problem, the four cases in one table, the policies, the trust model, the commands and every settled contract with its transaction. The full stories moved to [EVIDENCE.md](EVIDENCE.md), the example contracts to [EXAMPLES.md](EXAMPLES.md) and the deployment tables to [DEPLOYMENTS.md](DEPLOYMENTS.md), including the June 2025 payrolls, which stay labelled attested-only in the README too. `pnpm readme` generates the tables in all four. A test follows every link in the documents and every link from the site into the repo. The demo script opens on the two notes that paid 44 and 53 XLM. Its other scenes follow SPEC §12, and three of them moved to an optional list to stay within 90 seconds. |
| C37 | Contracts built on another platform | Cargo mixes the platform it runs on into its build hashes, so the pinned toolchain gives two of the five contracts other bytes on a Mac than on Linux x86_64. `pnpm demo` compared bytes and would have refused to start there. It now compares the interface when the bytes differ, says which contracts differ, and goes on. The live deployment and `pnpm check:wasm` still ask for the exact bytes, because the hashes that GitHub attests come from Linux. `rehearsal.yml` runs a visitor's steps on both platforms. |

---

## 4. Milestones in detail

Every milestone follows the same loop: write failing tests for each error path → implement → `cargo test` / `pnpm test` green → review against the SPEC §10 checklist → small conventional commits → push.

**M0 — fixtures and extractor.** pnpm workspace (`packages/core`, `apps/watcher`), Node ≥ 22.13, TypeScript 5.9.3, vitest, eslint. `packages/core`: constants, Horizon posting filter, memo decoding, hashing, the BEA extractor (pdfjs-dist 6.5.438 pinned). `apps/watcher`: `scan` (Horizon, paginated, sequence-gap check), `match` (index lookup → download → sha256 → compare), `extract`. Fixtures: `fixtures/commerce/postings.json` (15 postings with data source), `fixtures/commerce/horizon-sample.json` (raw official and spam records for filter tests), `fixtures/bea/*.pdf` + `index.json` (URL, retrieval time, headers, sha256, memo tx, period, label, expected value, release time). `scripts/verify-fixtures.ts` hashes and extracts every fixture offline and prints ✅ / ❌ (the Jan 22 replaced-document case must print the expected refusal). Tests: filter on real spam samples, extractor golden tests on all PDFs, a negative-value PDF, synthetic refusal cases.

**M1 — oracle.** Cargo workspace (`crates/fp-types`, `contracts/oracle`), `rust-toolchain.toml`, release profile from the Stellar template, locked soroban crates. fp-types: types, errors, claim encoder, `effective_status`, policy resolution, `OracleInterface` client trait. Oracle: the functions in §5.1 with the C-decisions above, `#[contractevent]` events, TTL bumps. Tests first: one per error, a bad signature traps, policy table cases, TTL asserted, events asserted, auth tree asserted. Golden vectors: deterministic **test-only** keys from a public seed, `fixtures/vectors/claims.json` written by a Rust test, and TS (`packages/core/claim.ts`, `policy.ts`) reproducing bytes, hash and signature. Done when `stellar contract build` succeeds.

**M2 — market + deploy + live market.** Market contract with the C12 rules and proptest payout properties. `packages/bindings` generated from the wasm. `scripts/setup-testnet` (keys into `FP_KEYS_DIR`, friendbot), `scripts/deploy --live|--demo` (upload, deploy, register series, write deployments JSON with every tx hash), `scripts/open-live-market` ("Will BEA's third estimate of Q3 2026 real GDP growth be ≥ 4.3%?": Label THIRD, Gte 43, closes 2026-12-23T13:29Z, resolve_by 2026-12-28T12:00Z, two bets). The live oracle also gets Q3 ADV + SECOND through the real pipeline, using pieces of M3 brought forward.

**M3 — pipeline + live capture.** `attest` (N local keys), `propose` (bindings, explorer link), `watch` (60 s cursor poll + SSE reconnects, dedupe by hash, re-fetch with ETag/Last-Modified on a hash mismatch because BEA re-uploads 16 min – 3 h after release), `fp verify <tx|date>` (Horizon or fixture memo, BEA or fixture PDF, extract, compare every signed field with the oracle; exits 0 or 1), `fp scan|markets|settle|claim`. Live run per §5.

**M4 — demo.** `pnpm demo`: fresh demo deployment; propose Q3 ADV/SECOND (and Q1 2026 for the bonus); Markets A (FirstPrint, Gt 40 → NO) and B (Label SECOND → YES); tamper cases (edited PDF hash ≠ memo, re-proposing ADV → `LabelExists`, one signature → `ThresholdNotMet`, challenge → Market C on Q2 2026 ADV voids and refunds); a summary table of explorer links written to `deployments/testnet.json`. `pnpm demo:local` runs the same on `stellar container start local`.

**M5 — web.** Vite + React, read-only apart from C19. Series timeline, version cards with "Verify in your browser" (fixture PDF → `crypto.subtle` vs. the Horizon memo), markets, tamper panel. Static deploy.

**M6 — hardening.** proptest for payouts and policy invariants, a cargo-fuzz target (nightly, non-blocking), CI (fmt, clippy, cargo test, `stellar contract build`, lint, test, `verify:fixtures`; optional local-network e2e), a cost report from simulation resources, and the US_PAYEMS_CHG attested-only series (ALFRED vintages, C18).

**M7 — docs and rehearsal.** README in the §11 order with generated tables, AGENTS.md, CLAUDE.md, TRUST_MODEL.md, DEMO.md, a provenance note (built Dec 20–29, AI-assisted, third-party libraries listed), a fresh-clone run following AGENTS.md only, then submission.

---

## 5. Live capture runbook (Dec 22–24)

1. **Dec 22:** re-check BEA's schedule and `release_dates.json`. Deploy the live oracle (window 1 h) and market. Propose Q3 ADV and SECOND through the pipeline. Open the THIRD market and place two bets. Commit `deployments/testnet-live.json`. Back up the keys (decision 1).
2. **Dec 23 13:30:** start `watch` (poll every 60 s). Log every step with UTC timestamps to `docs/LIVE_CAPTURE.md`.
3. **On a new official posting:** discover the PDF on the GDP page, sha256 = memo, extract (must give label THIRD, 2026Q3), attest, propose. If the hash doesn't match, re-fetch for up to 6 h (BEA re-uploads); never attest a mismatch.
4. **After the window:** `fp settle`, `fp claim` for both bettors, `fp verify`.
5. **If the estimate isn't final by Dec 28 12:00 (C23):** the watcher settles the market, which voids and refunds both stakes, and keeps watching until Dec 29 18:30. If nothing is posted by then, record that honestly.

---

## 6. Risk register

| Risk | Likelihood | Mitigation |
|---|---|---|
| Commerce posts late (up to about 28 h) or not at all | Medium | Window to Dec 29 18:30 (C23); the demo doesn't depend on it; void-and-refund is a valid ending |
| BEA re-uploads the PDF after Commerce hashes it | Medium (seen 3× in 2026) | Store every downloaded version with ETag; retry; refuse on mismatch |
| Keys lost between Dec 22 and Dec 28 | High in a cloud container | Decision 1 |
| Testnet entries archived during judging | High without bumps | C11 TTL policy; measured at about 120 days after the last write |
| pdfjs text layout differs on the Dec 23 PDF | Low–medium | Golden tests on 17 PDFs; fail closed; extract manually and propose only with matching output |
| Dependency drift (30.1.0, 17.5.0, TS 7) | Medium | Exact pins, lockfiles, `--locked` |
| Testnet reset | Low (none scheduled in 2026) | Scripts redeploy from scratch |
| Judges' machine lacks the CLI or wasm target | Medium | `rust-toolchain.toml` with the target; AGENTS.md install lines; `verify:fixtures` and tests work offline |
