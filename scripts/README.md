# scripts/

The programs behind `pnpm …`. [AGENTS.md](../AGENTS.md) says what each command prints; this page says which file it is, who runs it and what it writes. Pure functions stand in files of their own with a `*.test.ts` next to them. The programs that use them do the reading, the network calls and the writing.

## Check

| Command | File | Run by | Writes |
|---|---|---|---|
| `pnpm verify:fixtures` | `verify-fixtures.ts`; the checks are in `fixture-checks.ts` and `release-pages.ts` | anyone, CI | nothing |
| `pnpm coverage` | `coverage.ts`; the reports are read in `lcov.ts` | anyone, CI | reports in `target/coverage/` |
| `pnpm check:wasm` | `check-wasm.ts` | anyone, CI | nothing |
| `pnpm check:sdk` | `check-sdk.ts` | anyone, `sdk.yml` | builds in `target/any-sdk/` |
| `pnpm readme --check` | `readme.ts` | CI | nothing |

## Run the story

| Command | File | Run by | Writes |
|---|---|---|---|
| `pnpm demo`, `pnpm demo:local` | `demo.ts` gives the order, `demo/` has the chapters; the terms of the cover are in `june-jobs-cover.ts`, and those of the storm aid in `storm-aid.ts` | anyone; CI runs it on a local network | `deployments/testnet.json` or `local.json`, keys in `.keys/` |
| `pnpm cost-report` | `cost-report.ts` | after a demo | `docs/COSTS.md`, `docs/costs.json` |

## Operate the live deployment

These need the keys that only GitHub Actions has. [ops/README.md](../ops/README.md) shows how a run is requested and where its records are.

| Command | File | Run by | Writes |
|---|---|---|---|
| `pnpm live <action>` | `live.ts` names the commands, `live/` has what they do: `contracts.ts`, `figures.ts`, `markets.ts`, `passes.ts`, `watch.ts` | `live.yml` | `deployments/testnet-live.json` |
| `pnpm live watch` | `live/watch.ts`; what it still waits for is in `live-state.ts`, and how a release gets onto the oracle in `record-release.ts` | `watch.yml` | the same, and the captured document in `ops/live/captured/` |
| `pnpm live due` | `due.ts`, with `record-release.ts`; what it has in common with the weather's pass is in `hourly-pass.ts`; the markets and release times are in `next-markets.ts`, and the open offer of cover in `november-jobs-cover.ts` | `due.yml`, hourly around a release | the same |
| `pnpm live houston`, `pnpm live paris` | `live/figures.ts` | `live.yml` | Houston's corrected high and Paris's two numbers, in `deployments/testnet-weather.json` |
| `pnpm live paris-bets` | `live/markets.ts`; the terms are in `paris-bets.ts` | `live.yml` | a bet on each of Paris's two days, settled on both numbers, in the same file |
| `pnpm live weather` | `weather.ts`: what to record, open and settle on each pass | `weather.yml`, hourly while reports come out | the same file |
| | `ci/commit-results.sh` | these four workflows and `confirm.yml` | a commit with the results |
| | `ci/keep-assets.ts` | `web.yml`, when it publishes the site | the scripts of the last day's builds beside the new ones, for a page that a browser still has from before |

## Have GitHub confirm the figures

A witness contract ([`contracts/witness`](../contracts/witness/src/lib.rs)) passes on a figure only if GitHub has signed that the public code read the same in the official document. Neither command needs a key of ours.

| Command | File | Run by | Writes |
|---|---|---|---|
| `pnpm deploy:witness <commit> <deployment file>` | `deploy-witness.ts`, with `witness-spec.ts` | anyone | a witness beside the file's oracle, and its address in the file |
| `pnpm deploy:open <commit>` | `deploy-open.ts` | anyone | a new oracle whose three attestor keys are published, with Paris's real figures, an aid contract and a witness, in `deployments/testnet-open.json`. A second run goes on where the first one stopped; `--new` starts over |
| `pnpm confirmations` | `confirmations.ts` | `confirm.yml` after each run, or anyone | which runs on GitHub confirmed how many figures, read from the ledger, in both deployment files |
| `pnpm witness` | `witness.ts` | `witness.yml` only, because GitHub signs nothing elsewhere. `confirm.yml` calls it four times a day. | on testnet: the figures that it read again, in the witness contract |

## Write the generated parts of the documents

| Command | File | Writes |
|---|---|---|
| `pnpm readme` | `readme.ts`; the tables are in `readme-blocks.ts`, `live-capture.ts` and `docs/`, and `docs/documents.ts` lists which goes where | the marked blocks in `README.md` and `docs/`, and `docs/LIVE_CAPTURE.md` |
| `pnpm gen:bindings` | `gen-bindings.ts` | `packages/bindings/src/` |

## Fetch documents and evidence

The results are committed, so nobody has to run these. All of them refuse a source that doesn't read as expected.

| Command | File | Writes |
|---|---|---|
| `pnpm fetch:fixtures`, `pnpm fetch:release-pages` | `fetch-fixtures.ts`, `fetch-release-pages.ts` | BEA's PDFs and web pages in `fixtures/bea/` and `bea-html/` |
| `pnpm fetch:labor`, `pnpm fetch:storms`, `pnpm fetch:weather`, `pnpm fetch:paris` | `fetch-labor.ts`, `fetch-storms.ts`, `fetch-weather.ts`, `fetch-paris.ts` | the attested-only documents in `fixtures/labor/`, `storms/`, `weather/` and `paris/` |
| `pnpm fetch:archive-fixtures` | `archive-fixtures.ts` | ledger records from Stellar's history archive in `fixtures/commerce/archive/` |
| `pnpm fetch:evidence <topic>` | `fetch-evidence.ts`; the reading is in `evidence/`, and the files below check what was read | one topic each: |
| `… markets`, `… open` | `market-evidence.ts` | how Kalshi and Polymarket settled GDP and jobs, in `fixtures/markets/` |
| `… answers` | `revised-answers.ts` | every such question against the later estimates, in `fixtures/markets/` |
| `… terms` | `revision-rules.ts` | what their rules say about corrections, in `fixtures/markets/` |
| `… weather` | `weather-evidence.ts` | how much is bet on the weather, how often a day's high changed, and what Kalshi had paid on those days, in `fixtures/markets/` |
| `… stellar` | `stellar-demand.ts` | uses of the postings, and the government debt, prediction markets and Chainlink feeds on Stellar, in `fixtures/markets/` |
| `… rules` | `treasury-rule.ts`, `swap-indices.ts` | the US Treasury's rule and the index names of inflation swaps, in `fixtures/rules/` |
| `… storm` | `storm-bond.ts`, `stellar-aid.ts` | two bonds that paid by a hurricane's pressure, and aid that people get on Stellar, in `fixtures/cases/` |
| `… landfalls` | `landfalls.ts` | the first and the final pressure of every major hurricane that came ashore since 2015, in `fixtures/cases/`. It downloads 500 MB. |
| `… paris` | `paris-evidence.ts` | what bets on Paris's temperature paid on after two evenings on which the airport's thermometer jumped, and what the climate record says, in `fixtures/markets/` |
| `… correction` | `index-correction.ts` | what the US did for its bonds and its pensions when it corrected its price index in 2000, in `fixtures/cases/` |
| `… feeds` | `feed-history.ts`, `ampleforth.ts` | Chainlink's GDP feed and what a BEA revision did to Ampleforth, in `fixtures/feeds/` |
| `… contracts` | `evidence/stellar.ts` | another author's published contracts, in `fixtures/third-party/` |

`download.ts` and `sources.ts` do the downloading for them.
