# Contract interface

Every function, error and event of the four contracts that First Print runs. A test compares this page with the contracts' own specification (`scripts/docs/interface.test.ts`). Addresses are in [DEPLOYMENTS.md](DEPLOYMENTS.md). In Rust, most contracts need only the two calls in [`examples/first_print.rs`](../examples/first_print.rs), and the [README](../README.md#use-it-in-your-contract) shows how to use that file.

- A **period** is a number: `20263` is the third quarter of 2026, and `202506` is June 2025.
- A **value** is a whole number with the series' decimals: with one decimal, `43` is 4.3%.
- **Times** are Unix seconds.
- A **label** is an estimate's name in its series, such as `ADV`, `SECOND` or `THIRD`.

## Oracle

### Ask

Anyone can call these. To read without paying a fee, simulate the call.

| Function | Answer |
|---|---|
| `resolve(series, period, policy)` | `Ready(value, label, released_at)`, `Pending` or `Unavailable`. The policy is `Label(name)` for one estimate, `FirstPrint` for the first one that the admin hasn't marked as cancelled, or `AsOf(time)` for the newest one released by then. `Pending` can still become `Ready`. `Unavailable` means that the estimate was marked as cancelled. |
| `vintages(series, period)` | Every record of the period in the order it was proposed: the value, the document's hash, the trust tier, Commerce's transaction and the status as of now |
| `period(series, period)` | The same records, and the estimates that were marked as cancelled |
| `series(id)` | The unit, the number of decimals, and the names of the estimates in order |
| `attestors()` | The attestors' public keys, and how many of them have to sign |
| `config()` | The admin, the challenge window, the bond, and how long `AsOf` waits |

### Change

| Function | Who | What it does |
|---|---|---|
| `propose(series, period, v, sigs)` | Anyone who has enough attestors' signatures | Stores a new version. It becomes final when the challenge window ends. |
| `challenge(challenger, series, period, label, reason)` | Anyone, during the window, with the bond | Freezes the version until the admin has ruled |
| `resolve_dispute(series, period, label, keep)` | The admin | Keeps the version, and the admin gets the bond; or voids it, and the challenger gets it back |
| `skip_label(series, period, label)` | The admin | Marks an estimate as cancelled, so that the next one can be recorded. Only while the estimate has no record, or only voided ones. |
| `register_series(series, unit, scale, labels)` | The admin | Adds a series. It can't be changed afterwards. |
| `set_attestors(attestors, threshold)` | The admin | Replaces the attestors' keys |

There is no function that changes or deletes a stored version.

### Errors

| Code | Error | When |
|---|---|---|
| 1 | `SeriesUnknown` | No series has this name. |
| 2 | `LabelNotAllowed` | The series has no estimate with this name. |
| 3 | `LabelOutOfOrder` | An earlier estimate is still missing and wasn't marked as cancelled. |
| 4 | `LabelExists` | This estimate is on record already. A revision needs its own label. |
| 5 | `ReleaseNotMonotonic` | The release time isn't between those of the estimates before and after it. |
| 6 | `ReleaseInFuture` | The release time hasn't come yet. |
| 7 | `AnchorBeforeRelease` | Commerce's posting is older than the release. |
| 8 | `DuplicateDocHash` | Another estimate of the same period came from this document. |
| 9 | `ThresholdNotMet` | There are too few signatures. |
| 10 | `DuplicateSigner` | An attestor signed twice, or the signatures aren't in the order of the keys. |
| 11 | `ChallengeWindowClosed` | The challenge came after the window. |
| 12 | `NotDisputed` | The admin can rule only on a disputed version. |
| 13 | `AlreadyFinal` | A dispute over this version was already decided, and it was kept. |
| 14 | `UnknownAttestor` | A signature names a key that isn't in the set. |
| 15 | `InvalidConfig` | The threshold is zero or larger than the number of keys, there are more than 16 keys or one of them twice, the window is zero, or the bond is negative. |
| 16 | `LabelSkipped` | This estimate was marked as cancelled. |
| 17 | `SeriesExists` | A series with this name is already registered. |
| 18 | `InvalidSeries` | The series has no labels, more than 8 or one of them twice, or it has more than 18 decimals. |
| 19 | `VintageNotFound` | There is no live record of this estimate. |
| 20 | `AlreadyDisputed` | Somebody has already challenged this version. |
| 21 | `InvalidAnchor` | A government-anchored version has no posting or one from the future, or an attested-only version has one. |
| 22 | `TooManyAttempts` | This estimate was voided four times. |

A wrong signature has no code. The host's check stops the call.

Soroban passes on the error of a contract that was called. So when the token refuses a payment, its code comes back under the name that the number has here. Too little balance is the token's 10: `challenge` without the bond ends with `DuplicateSigner`, and a `bet` above the balance with the market's `SeriesUnknown`. Nothing is stored in either case.

### Events

`series_registered`, `proposed`, `skipped`, `challenged`, `dispute_resolved` and `attestors_set`. The events about one version have the series, the period and the label as topics.

## Witness

The oracle's answers, but only those that GitHub has confirmed. The two calls in [`examples/first_print.rs`](../examples/first_print.rs) are the same here, so a contract can name this address instead of the oracle's. What that changes is in the [trust model](TRUST_MODEL.md#the-witness).

| Function | Who | What it does |
|---|---|---|
| `resolve(series, period, policy)` | Anyone | The oracle's answer if a run on GitHub has confirmed the version, and `Pending` until then. `FirstPrint` is the series' first version and no other, and `AsOf(time)` is always `Unavailable`. |
| `series(id)` | Anyone | As on the oracle |
| `runs(series, period, label)` | Anyone | The runs that confirmed the version: the one of the account that counts first, then those of up to 20 others |
| `config()` | Anyone | The oracle, the code and the account that count, GitHub's keys, the hash of the first ones, and the run that renewed them last |
| `confirm(token, key, claims)` | Anyone with a job token of GitHub's | Checks the token and keeps the claims that the run made. `key` is the place of GitHub's key in the list. |
| `renew(token, key, keys)` | Anyone with a job token of the account that counts | Replaces GitHub's keys with the list that the run has read |

| Code | Error | When |
|---|---|---|
| 1 | `InvalidKeys` | The list of keys is empty, or something in it isn't a 2048-bit RSA modulus. |
| 2 | `UnknownKey` | The list has no key at this place. |
| 3 | `NotAToken` | It isn't made like a job token, or a field is missing. |
| 4 | `BadSignature` | GitHub didn't sign it, or not with this key. |
| 5 | `OtherIssuer` | It isn't from GitHub Actions. |
| 6 | `OtherCode` | Another workflow ran, or another commit of it. |
| 7 | `OtherMachine` | The code ran on a machine that isn't GitHub's. |
| 8 | `OtherResult` | The run made other claims than these, or read other keys. |
| 9 | `OtherAccount` | Only the account that counts can renew the keys. |
| 10 | `NothingNew` | The contract knows all of this already, or has a newer list of keys, or its list of other accounts is full. |

Its events are `confirmed` and `keys_renewed`.

## Market

| Function | Who | What it does |
|---|---|---|
| `create(creator, terms)` | Anyone | Opens a market and returns its number. The terms fix the question, the policy, the threshold and both deadlines. |
| `bet(user, id, side, amount)` | Anyone, until betting closes | Puts a stake on `Yes` or `No` |
| `settle(id)` | Anyone, once betting has closed | Asks the oracle and fixes the outcome: `Yes`, `No`, or `Void`, which refunds every stake |
| `claim(user, id)` | A bettor, once | Pays what the outcome gives them |
| `market(id)` | Anyone | The terms, the pools and the outcome |
| `position(id, user)` | Anyone | One person's stakes |
| `market_count()` | Anyone | How many markets there are. The next one gets this number. |
| `config()` | Anyone | The oracle and the token that every market here uses |

| Code | Error | When |
|---|---|---|
| 1 | `InvalidTerms` | The terms name another oracle or token, their deadlines are in the past or in the wrong order, or the question is empty or longer than 200 bytes. |
| 2 | `InvalidAmount` | The stake is zero or less. |
| 3 | `BettingClosed` | The bet came too late. |
| 4 | `AlreadySettled` | The outcome is fixed. |
| 5 | `NotReady` | Betting is still open, or the oracle's answer is still `Pending` and the deadline hasn't passed. |
| 6 | `NotSettled` | Nobody has settled the market yet. |
| 7 | `NothingToClaim` | This person has no stake, or lost it. |
| 8 | `AlreadyClaimed` | This person was already paid. |
| 9 | `ScaleMismatch` | The threshold has other decimals than the series. |
| 10 | `SeriesUnknown` | The oracle has no such series. |
| 11 | `LabelNotAllowed` | The series has no estimate with this name. |
| 12 | `MarketNotFound` | No market has this number. |
| 13 | `OracleError` | The oracle couldn't be read. After the deadline the market voids instead. |

Its events are `created`, `bet`, `settled` and `claimed`.

## Price feed

The functions of [SEP-40](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0040.md), Stellar's draft standard for price oracles, over one of the oracle's series. The asset's name says which version is meant: `20263_SECOND` is the second estimate, `20263_FIRST_PRINT` the first print, and `20263` whatever was official at the time asked for.

| Function | Answer |
|---|---|
| `lastprice(asset)` | The figure with 14 decimals and the time of the current tick, or nothing until it is final |
| `price(asset, timestamp)` | The figure at that time, or nothing |
| `prices(asset, records)` | The same figure for up to 20 ticks, the newest first |
| `assets()` | Every name the oracle holds a record for |
| `base()` | The series' unit |
| `decimals()` | 14 |
| `resolution()` | 300 seconds |
| `config()` | The oracle, the series and the first period in the list |

| Code | Error | When |
|---|---|---|
| 1 | `InvalidSeries` | At deployment: the series has more than 14 decimals, or a label too long for a name. |
| 2 | `InvalidPeriod` | At deployment: the first period is no quarter and no month. |

It changes nothing, so it has no events.
