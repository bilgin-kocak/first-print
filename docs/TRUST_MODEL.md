# Trust model

What First Print guarantees, who has to be trusted for what, and what this version simplifies. The contract behaviour described here is in `contracts/oracle/src/lib.rs`, `contracts/witness/src/lib.rs`, `contracts/market/src/lib.rs` and `crates/fp-types`. The C-numbers refer to the decisions in [PLAN.md §3](PLAN.md).

## The chain of evidence

For a government-anchored GDP version, each link can be checked without trusting First Print:

1. **BEA publishes a PDF.** It is a US government work at a bea.gov URL. `fixtures/bea/index.json` records the URL, retrieval time and HTTP headers of every copy committed here.
2. **Commerce posts its hash on Stellar mainnet.** Account `GAZT5K7U6TA6EDYLRDULSTMXMLJQP3WN77MCC2Y6FZUTFWKSOYSXWTY2` pays itself with `MEMO_HASH` = SHA-256 of the PDF. Only such self-payments count. Everything else on the account is spam from other accounts and is ignored (`packages/core/src/commerce.ts`).
3. **The figures are extracted deterministically.**
   - The extractor (`packages/core/src/extract.ts`, pinned `pdfjs-dist` 6.5.438) reads the title, the embargo line and one sentence for each figure: real GDP growth (`bea-gdp-headline/1`) and the change in PCE prices (`bea-pce-prices/1`). Each figure becomes a signed claim of its own, for a series of its own, with the same document hash and posting.
   - It refuses on an unknown title, a title quarter that differs from the figure's, or zero or several matches for a sentence (C14, C32).
   - `bea-gdp-headline-html/1` and `bea-pce-prices-html/1` apply the same rules to BEA's web page for the release. They are ready for January 2027, when the PDF ends. Nothing is attested from them yet (C21).
4. **Attestors sign a canonical claim** (SPEC §5.3, C13). The claim covers:
   - the network ID and the oracle's address, so a signature can't be replayed on another network or oracle;
   - the series, period, label and the attempt number (C2), so a signature over a voided record can't be reused;
   - the value, release time and document hash;
   - the tier, the Commerce transaction, its ledger and time;
   - the extractor ID.
5. **The oracle checks what it can and stores the version append-only.**
6. **Anyone can recheck links 1–4** with `pnpm fp verify <commerce-tx>`. It refetches the posting from Horizon or the history archive and the PDF from bea.gov, then compares the result with the stored label, value, release time, document hash, extractor ID and anchor.

The contracts' own code can be traced too. GitHub builds them from this repo and signs the hash of each wasm, so the code of the live oracle, fetched from testnet, leads back to the commit it was built from ([README](../README.md#check-that-the-live-oracle-runs-this-code)). That says where the code came from, not that it is free of bugs. It has had no outside audit.

The contract cannot read mainnet, so it cannot check link 2 itself. It relies on the attestors for the anchor. What it does guarantee is that the anchor is signed, stored next to the value, and public, so a false anchor is detectable by anyone and is a reason to challenge.

The tier works the same way. The oracle stores it but doesn't tie it to a series, and `resolve` doesn't return it. A GDP version signed as attested-only would be accepted, and `vintages` would show it as such. The watcher proposes GDP only with a Commerce posting.

## What the oracle enforces

`propose` is open to anyone. It checks, in this order:

| # | Check | Error |
|---|---|---|
| 1 | The series is registered and the label is one of its labels | `SeriesUnknown`, `LabelNotAllowed` |
| 2 | The label isn't skipped and has no non-voided record. At most 3 re-proposals after voids. Every earlier label has a non-voided record or was skipped (C1, C2, C6). | `LabelSkipped`, `LabelExists`, `TooManyAttempts`, `LabelOutOfOrder` |
| 3 | `released_at` ≤ now, and strictly between the release times of the non-voided earlier and later labels | `ReleaseInFuture`, `ReleaseNotMonotonic` |
| 4 | Government anchor: non-zero transaction hash, ledger > 0, `released_at` ≤ `posted_at` ≤ now. Attested-only: an all-zero anchor (C10). | `InvalidAnchor`, `AnchorBeforeRelease` |
| 5 | The document hash isn't used by another non-voided record of the same quarter | `DuplicateDocHash` |
| 6 | At least `threshold` signatures, strictly increasing attestor indices, known keys, each valid over the canonical claim. An invalid signature makes `ed25519_verify` trap, so the call fails. | `ThresholdNotMet`, `DuplicateSigner`, `UnknownAttestor` |

There is **no update and no delete**. A stored record only changes status:
- **Proposed → Final** when the challenge window ends. This is computed on read, not stored.
- **Proposed → Disputed** on a challenge.
- **Disputed → Final or Voided** on the admin's ruling.

The property test (`contracts/oracle/src/invariants.rs`) and the fuzz target (`contracts/oracle/fuzz`) send the oracle random sequences of operations. After each one they compare it with a separate model of these rules (`crates/fp-testkit/src/model.rs`):
- a proposal, a challenge, a ruling or a skip is accepted exactly when the rules allow it (only the fuzz target sends missing, repeated, unknown and invalid signatures);
- records are append-only;
- final and voided records never change;
- there is at most one live record per label;
- the escrowed bonds equal the disputed count × bond;
- every policy answer is the model's answer.

## Settlement policies

`resolve(series, period, policy)` returns `Ready(value, label, released_at)`, `Pending` or `Unavailable`. "Live" means non-voided.

| Policy | Ready | Pending | Unavailable |
|---|---|---|---|
| `FirstPrint` | The live record of the first label that wasn't skipped is `Final` | Otherwise. A voided first print stays `Pending` until that label is proposed again (C3), or until the admin skips it, and then the next label counts. | Every label was skipped |
| `Label(l)` | The live record of `l` is `Final` | Otherwise | `l` was skipped |
| `AsOf(t)` | `now` ≥ `t` + `as_of_grace`, and every live record released at or before `t` is `Final`. The answer is the latest of them. | Otherwise, including when no record exists yet and before the grace period has passed, because Commerce posts after BEA releases (C8) | Every label was skipped |

For GDP the records are the advance, second and third estimates. BEA's annual updates revise earlier quarters again, and the oracle doesn't store those revisions, so `AsOf` never answers with one.

The market contract has **no admin**:
- `create` fixes the oracle (bound at construction, C12), series, period, policy, comparison, threshold, betting close and `resolve_by`.
- `settle` is open to anyone after betting closes:
  - `Ready` resolves YES or NO, or void if the winning pool is empty;
  - `Unavailable` voids the market;
  - `Pending` returns `NotReady` until `resolve_by`, then voids;
  - if the oracle can't be read, `settle` fails until `resolve_by`, then voids.
  - `settle` doesn't run by itself. If the estimate becomes `Final` after `resolve_by` but before anyone calls `settle`, the market resolves on it.
- `claim` pays `stake × total / winning pool` (rounded down) or refunds a void market, once per user.

Property tests check that payouts never exceed the pool, that refunds are exact and that claims are idempotent.

The four [example contracts](EXAMPLES.md), [`examples/aid`](../examples/aid/src/lib.rs), [`examples/note`](../examples/note/src/lib.rs), [`examples/swap`](../examples/swap/src/lib.rs) and [`examples/cover`](../examples/cover/src/lib.rs), have no admin either:
- The most that either side can owe is paid in at the start, so nobody waits for the other side to pay.
- `pay` and `settle` are open to anyone, and the first call fixes the amounts. Each side is then paid by itself: if one can't take the token, because its trustline is gone or its limit too low, its share stays in the contract until a later call, and the other side has its money (C39).
- `Unavailable` sends that part of the aid back to the fund, and gives the base coupon, a revision of zero, or the price of the cover back. So does `Pending` after `fallback_at`, if somebody makes the call before the estimate becomes `Final`.
- One aid contract holds the aid for every event. The fund signs the terms once, with the list of people, and pays everything in. After that it can't change the list, the line or the versions, and it gets a part back only when none of that part's versions can reach the line any more, or after `fallback_at`. People on the list sign nothing and return nothing. They do have to trust the fund for the list. A person who can't take the token keeps a claim to it in the contract, and the others are paid.
- One swap contract holds every swap. `open` needs both sides' signatures over the same terms, and property tests check that a swap never pays out more or less than was paid into it.
- One cover contract holds every offer. A buyer trusts the oracle and the terms, not the writer: the writer's money is in the contract before anybody can buy, and property tests check that an offer pays out exactly what was paid into it.
- The cover contract doesn't look at the oracle when it sells. The writer has to close sales before a figure is out, or a buyer who knows it takes the whole offer.
- `fallback_at` needs room. Until then the last figure has to be released, posted and final, and a ruling made if it is challenged. After it, either side of a cover can settle while a figure is still pending, and the buyers get the price back instead of the cover. The writer may be the one who challenges, so a buyer should refuse an offer whose deadline is close.
- The terms of all four name their oracle, and the money waits for its answer. First Print's oracle can't be upgraded or switched off. Another one could stop answering, and then the money would stay in the contract.

## The price feed

[`contracts/feed`](../contracts/feed/src/lib.rs) shows one of the oracle's series through SEP-40, the draft standard that Reflector's price feeds answer (C27). It adds no one to trust: it has no admin, holds no money and can't be upgraded, and every answer comes from the oracle's `resolve`.

- **A name fixes the version.** `20263_SECOND` is `Label(SECOND)` and `20263_FIRST_PRINT` is `FirstPrint`. A bare `20263` works only with a time, through `price(asset, t)`, and is `AsOf` the last 300 s tick at or before `t`.
- **No answer rather than a wrong one.** `Pending`, `Unavailable`, an unknown name and a time before the release all give `None`.
- **The timestamp isn't the release time.** SEP-40 consumers refuse old prices, so a final estimate has the same price at every tick from its release on. `lastprice` returns the current tick.
- **What gets lost.** SEP-40 returns a number and a time. A consumer can't tell "not out yet" from "cancelled" or "disputed", nor see the trust tier. A contract that needs those should call the oracle.
- **What the consumer decides.** How long it waits and what it does without a price are its own rules. Commerce has posted 0.5–28.5 h after a release, and the challenge window follows, so a deadline sooner than that ends without an answer. Some consumers also refuse prices of zero or below. GDP growth can be negative.

## The witness

[`contracts/witness`](../contracts/witness/src/lib.rs) has the oracle's `resolve`, and the signatures of the oracle's keys aren't enough for it (C47). It answers with a version only if GitHub has signed that our public code, at one fixed commit, made the same claim from the official document: the same value, release time, document hash, posting and extractor, for the same oracle, series, period and version.

1. GitHub runs [`witness.yml`](../.github/workflows/witness.yml) on a machine of its own. Our deployment files on `main` tell it which versions there are and where their documents should be. [`derive.ts`](../apps/watcher/src/derive.ts) refuses every address that isn't the agency's or that of the archive named for it, downloads the document, and reads the figure. If BEA no longer has the PDF of a growth report, the code takes our copy, and its hash has to be the one that Commerce posted.
2. The code asks GitHub for a job token whose audience is the hash of the claims it made. GitHub signs in the token which commit of which workflow ran, on whose machine, and for which account.
3. `confirm` checks all of that on chain: GitHub's RSA signature, the issuer, the commit, the machine and the hash. Then it keeps each claim with the run that made it. Anybody can send a token in.

**What our keys can still do:** leave a number out, challenge it, void it, or cancel the release. The witness then says `Pending` or `Unavailable`. Whoever holds the keys knows the number before choosing, and one side can gain by it. The market refunds both sides. In the other contracts the side that put up the money does better: the aid's fund, or the house of a bet on Paris, has its money back at once, the buyers of cover get their price back and no cover, a note pays its base coupon, and a swap pays nothing. Each of these steps is a public transaction. Nothing else guards against a wrong one.

They can't make the witness answer with a number that the code didn't read in the document. [Try it](https://bilgin-kocak.github.io/first-print/#keys): the three signing keys of one of our oracles are published.

**What you trust instead:**

- **GitHub**, its machines and its signing keys. Whoever controls them can confirm anything. GitHub also stores the secret that the live oracle's keys are made from, so it could record a wrong number there and confirm it, without us.
- **The code at that commit.** Everybody can read it. Its packages are pinned by hash in the lockfile.
- **The websites it reads**, over TLS. For US growth and inflation that is bea.gov, and Commerce's hash on Stellar mainnet has to match, as SDF's Horizon shows it. Hurricane pressures come from the hurricane center, and Paris's official record from Météo-France's own file. The rest comes from public archives and not from the agencies: the St. Louis Fed's for US jobs, and Iowa State University's for the weather service's bulletins and the airport's reports.
- **That the named account is a personal one.** An organisation can have GitHub start its larger machines from a disk image of its own, and the token says the same about those. A personal account can't. `config` shows the account's number, and `https://api.github.com/user/<number>` whether it is a `User`.
- **That the contract began with GitHub's keys.** With a key of their own in the first list, whoever deployed the contract could have signed anything until the next renewal. `config` keeps the hash of that list as `first_keys`.

**Limits:**

- **`AsOf` has no answer here.** It means the latest version on record, and no signature can show that a later one wasn't left out.
- **`FirstPrint` is the series' first version, and no other.** If that release is cancelled, the oracle goes on to the next one. The witness says `Unavailable`, or whoever cancels could choose the number.
- **The first document counts.** Where an agency can publish two that both say they are the same version, such as two evening bulletins for one day, the code takes the first one.
- **Paris's record comes out anew every morning**, and doesn't say when a day's number was first in it. So its release time here is that of the edition in `fixtures/paris/`, Dec 31, 2026. Ask for it by name, with `Label(RECORD)`: `AsOf` an earlier day gives the airport's number. The code at that commit has the edition for two days only, so this witness can't confirm the record of a third.
- **A number is read once for each account.** An account's first run reads all of them. Later runs skip what that account has confirmed, so they wouldn't notice a document that changes afterwards.
- **An older reader stays unconfirmed.** Hurricane Patricia's two pressures were recorded with an earlier version of our reader, so the live witness has no answer for them.
- **GitHub changes its keys.** The same code reads the new list, and a known key signs for it. If GitHub replaced all of them before that, this witness could learn nothing new, and a new one would be needed.
- **A job token becomes public.** Everybody can read it on the ledger. It names one hash as its audience, so it opens nothing elsewhere, and it runs out after a few minutes.
- **The signature check is our own code**, because Soroban has no function for RSA. [Its tests](../contracts/witness/src/test.rs) give it a real token of GitHub's and many broken ones. Nobody outside has reviewed it.

## Who must be trusted, for what

| Actor | Can | Cannot |
|---|---|---|
| **BEA and Commerce** | Publish and hash the official document. The source of truth. | — |
| **Attestors** (threshold of N keys) | Sign claims. A threshold of them could sign a wrong value or a false anchor. | Change or delete a stored record; skip the challenge window; get a claim accepted for another network, oracle or attempt |
| **Submitter** (anyone) | Pay the fee to put a signed claim on chain | Alter a signed claim |
| **GitHub** and the account named in a witness | Confirm what the code at the named commit read. Only contracts that ask the witness depend on it. The live oracle's secret is stored at GitHub too. | Make the witness answer with a version that the oracle doesn't hold |
| **Challenger** (anyone, with the bond) | Freeze a `Proposed` record inside its window. Markets on it then wait, and void at `resolve_by` if it is not ruled on. | Challenge a `Final` record or after the window |
| **Admin** | <ul><li>Register series (immutable once registered, C9)</li><li>Skip a label (a cancelled release)</li><li>Replace the attestor set</li><li>Rule on disputes: keep, and the bond goes to the admin; or void, and the challenger is refunded</li></ul> | Edit or delete a record; move bettors' funds; touch the market contract |
| **Market settler** (anyone) | Trigger settlement once the answer is known. For a late estimate the moment of that call can matter ([limits](#limits-worth-knowing)). | Settle on anything but the oracle's answer at that moment, or settle twice |

`pnpm demo` runs into four of these limits on purpose, once with all three attestors' keys and once with the admin's. The [failed transactions](DEPLOYMENTS.md#what-was-refused) are on testnet.

The admin is the main centralization point. A malicious admin could:
- skip a label before it is proposed, or after its record was voided, so `Label` markets on it void and `FirstPrint` markets move to the next estimate. In the example contracts [one side gains by that](#the-witness);
- install attestor keys it controls;
- rule wrongly on a dispute.

Each of these is a public, evented transaction. Only the attestor set can be changed back.

## This version, stated plainly

- **One operator runs everything.** In the live deployment the admin and all three attestor keys are derived from one secret: `HMAC-SHA256(FP_MASTER_SEED, "first-print/v1/key/" + role)`. That secret is held as a GitHub Actions secret. In `pnpm demo` they are random keys in `.keys/`. "2 of 3 signatures" exercises the mechanism; it is not independence. A contract that doesn't want to rely on it can ask [the witness](#the-witness).
- **The signing keys of one oracle are public.** `deployments/testnet-open.json` is a copy whose three attestor keys everybody can compute, with Paris's real figures on it. It is there to be cheated. Whatever else it holds came from visitors. Its admin key was made for the deployment and not kept, so nobody can cancel or rule there.
- **Testnet only.** Stakes are testnet XLM through the native asset contract. Commerce postings are read from mainnet and never written.
- **Challenge windows are short.** The demo uses 30 s and the live oracle 1 h (C17). The production default would be 24 h.
- **Labor data is attested-only.** No government hash exists for BLS releases. `pnpm demo` proposes the four June 2025 payroll versions (`US_PAYEMS_CHG`: FIRST +147K, REV1 +14K, REV2 −13K, BENCH −20K) as `AttestedOnly` with an all-zero anchor, and the live oracle holds the same four. The documents are ALFRED vintages of PAYEMS, committed in `fixtures/labor/` with their source URLs; `pnpm verify:fixtures` rehashes and re-extracts them. Nothing but the attestors' signatures says those files are what BLS published, and the web app, the README and [DEPLOYMENTS.md](DEPLOYMENTS.md#june-2025-payrolls-attested-only) label them that way.
- **The weather is attested-only.** The US National Weather Service posts no hash of its reports. The oracle stores the SHA-256 of each text, without the archive's own marks around it. The hourly job reads a report from the service's own server and signs it only if Iowa State University's archive has the same text. The site's "Check in your browser" compares both with the oracle again.
- **Paris's temperatures are attested-only.** Neither the airport nor France's weather service posts a hash. The live oracle holds two versions of the high of two days (`PAR_HIGH_TEMP_C`): `REPORTS`, the highest of the airport's half-hourly reports, and `RECORD`, the official climate record. For the reports it stores the hash of the day's 48 lines, and for the record that of the table's heading and the station's line for the day. The table gives both numbers quality code 1: validated by an automatic check or by a climatologist. Both documents are in `fixtures/paris/`, and `pnpm verify:fixtures` reads them again.
- **Storm data is attested-only too.** The US National Hurricane Center posts no hash of its documents. The live oracle holds two versions each of the pressure at landfall of Hurricane Patricia (`NHC_LANDFALL_MB`: UPDATE 920 mb, REPORT 932 mb) and Hurricane Melissa (892 and 897 mb), read from the documents in `fixtures/storms/`. A report's cover gives a date without an hour, so its release time is set to the end of that day (UTC), never earlier than the report itself. Both reports are later editions of the first ones, and carry the date of the edition that was read.
- **TTL.** Every transaction that touches a period's entry, its series or the contract instance extends it to about 120 days once it falls below 30 days (C11). That includes writes and reads through `resolve`. Testnet's default TTL would expire within about a week. A simulated read extends nothing, and most readers of the feed only simulate, so the live action `feed` sends one call that renews it.

## Limits worth knowing

- **Annual updates.** Once a year BEA also revises earlier quarters. Its Sep 30, 2026 release moved Q1 2026 from 2.1% to 2.5% ([`gdp2q26-3rd.pdf`](../fixtures/bea/gdp2q26-3rd.pdf), page 1). The oracle stores the advance, second and third estimates only, so `AsOf` a later date still answers 2.1% for that quarter.
- **Renamed releases.** A series' list of estimates is fixed when it is registered. For Q3 2025 BEA published an "initial" and an "updated" estimate instead of the usual three. `pnpm demo` replays that quarter on a series of its own, `US_GDP_2025Q3`, where the admin marks the advance estimate as cancelled, as BEA did. On the regular series the admin could only mark the missing estimates as cancelled, and every market on that quarter would refund.
- **Late estimates.** After its deadline a market or a note settles on what the oracle says at the first call: a refund (or the base coupon) while the estimate is still pending, or the estimate itself if it has become final by then. Anyone can make that call.
- **Late versions and `AsOf`.** Once `Ready`, an answer to `FirstPrint` or `Label` never changes. An answer to `AsOf(t)` can: if a version released by `t` is proposed after `t` + `as_of_grace`, the answer is `Pending` again and then the new figure. So a contract should store the first `Ready` answer, as the market, the note and the swap do. The price feed stores nothing, so its price for a bare `20263` can change this way.
- **A voided version and `AsOf`.** `AsOf(t)` passes over a voided version. If a second estimate is voided after a challenge, the answer is the first estimate again until the second is proposed once more. A contract that needs one estimate and no other should ask for it by name.
- **A challenge is cheap.** On the live oracle it takes a bond of 10 XLM to freeze a figure inside its window, right or wrong. If the figure is kept, the challenger loses the bond; until then every contract waits for it, and one whose deadline passes refunds. So whoever would lose by a figure can gain by delaying it. In production the bond has to grow with the money that waits, and the deadline has to leave room for a ruling.
- **A challenger can hold up a ruling.** Voiding a version sends the bond back in the same call, so the ruling fails if the challenger's account can't take the money. With XLM that takes a trick, an offer to buy as much XLM as an account can hold; with an asset that needs a trustline, dropping it is enough. The version then stays disputed, markets on it refund at their deadline, and the bond is stuck too. The next version of the oracle should let challengers collect the bond in a call of their own, as the note and the swap do.
- **Old postings.** SDF's Horizon keeps about 13 months. `fp verify` reads an older posting from Stellar's history archive. The archive can't be searched by hash, so this works for the postings in [`postings.json`](../fixtures/commerce/postings.json), whose ledger is known.
- **Market numbers.** Two `create` calls in the same ledger compete for the next market number, and the later one fails. The explorer retries, and other clients must too.

## Roadmap

- **Independent attestors**, staked, each running the open extractor; the threshold then means something. Until then, [other GitHub accounts](EXAMPLES.md#confirm-the-numbers-from-your-own-github-account) can already confirm the figures.
- **A dispute council** (a multisig or a vote) instead of one admin, with the ruling recorded on chain.
- **zkTLS proofs** for agencies that don't post hashes: prove that a document came from bls.gov or nhc.noaa.gov over TLS, which would upgrade attested-only data. The witness's GitHub signature is a first step: it says that a public program read the page, not that the agency signed it.
- **More series** as agencies post hashes, and a production challenge window of 24 h.
