# AGENTS.md

How to build, run and check First Print, for people and for coding agents. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) says which file holds which rule, [docs/INTERFACE.md](docs/INTERFACE.md) lists what each contract offers, and [docs/TRUST_MODEL.md](docs/TRUST_MODEL.md) says whom you have to trust. The brief is in [docs/SPEC.md](docs/SPEC.md), and the decisions that refine it are in [docs/PLAN.md](docs/PLAN.md) §3.

## Prerequisites

| Tool | Version | Needed for |
|---|---|---|
| Node.js | ≥ 22.13 (`.nvmrc`: 22) | everything in TypeScript |
| pnpm | 10.28.0 (`packageManager` in package.json) | installing and running scripts |
| Rust (rustup) | 1.97.0 with the `wasm32v1-none` target, from `rust-toolchain.toml` | contracts and their tests |
| A C compiler | any recent: `build-essential` on Debian and Ubuntu, `xcode-select --install` on a Mac | Rust's build scripts |
| Stellar CLI | 30.0.1 | `stellar contract build`, so `pnpm demo` and `pnpm check:wasm` |
| Docker | any recent | `pnpm demo:local` only |

The dev container in `.devcontainer/` installs all of this except Docker. Open the repo [in GitHub Codespaces](https://codespaces.new/bilgin-kocak/first-print) or in VS Code (“Reopen in Container”), and go on with [the commands](#commands-and-what-they-print).

Otherwise clone the repo first; `rustup toolchain install` below reads its `rust-toolchain.toml`.

```bash
git clone https://github.com/bilgin-kocak/first-print.git && cd first-print
```

The lines below work on Linux and on a Mac. Install Node.js 22 from nodejs.org or your version manager; then:

```bash
corepack enable
```

```bash
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --default-toolchain none
```

The installer puts `rustup` on your PATH for new shells. In the same shell, load it first:

```bash
. "$HOME/.cargo/env"
```

```bash
rustup toolchain install
```

The Stellar CLI on Linux x86_64 (CI checks this tarball's SHA-256: `48c70074020e09af0a3ebbd2bf62d53c9aec47935e49a112d3cd90fb4e37658f`):

```bash
curl -sSfL https://github.com/stellar/stellar-cli/releases/download/v30.0.1/stellar-cli-30.0.1-x86_64-unknown-linux-gnu.tar.gz | sudo tar xz -C /usr/local/bin stellar
```

On a Mac with Apple silicon (SHA-256 `53e126c7be4ec096809a44cececdc7dee5131f261f3c8b85bdafb98053556d55`):

```bash
sudo mkdir -p /usr/local/bin && curl -sSfL https://github.com/stellar/stellar-cli/releases/download/v30.0.1/stellar-cli-30.0.1-aarch64-apple-darwin.tar.gz | sudo tar xz -C /usr/local/bin stellar
```

Anywhere else, build it from source, which takes several minutes:

```bash
cargo install --locked stellar-cli@30.0.1
```

## Commands and what they print

Every command runs from the repo root.

### `pnpm i`

Installs the workspace (`packages/*`, `apps/*`). The lockfile is committed: `pnpm install --frozen-lockfile` is what CI runs.

### `pnpm test`

Vitest, offline, less than a minute. It covers the extractors on every committed PDF and web page, the Commerce posting filter, canonical claim bytes against the golden vectors, the policy mirror, the watcher, `fp verify`, the generated tables in the README and `docs/`, every link in the documents, the interface reference, the quoted evidence and the web app (jsdom). It also damages a copy of the fixtures, one file at a time, and expects `pnpm verify:fixtures` to notice.

```
 Test Files  128 passed (128)
      Tests  2040 passed (2040)
```

### `pnpm test:rust`

`cargo test --workspace`: the oracle (68 tests), the market (25), the price feed (19), the witness (24), four example contracts, aid in parts (21), a GDP-linked note (18), a swap on a revision (21) and cover against one (22), and the shared rules (6). They include one test per contract error, model-based property tests for the oracle's invariants, and payout properties for the market, the aid, the note, the swap and the cover. The feed is also tested with another author's published market (`fixtures/third-party/`). Every `test result:` line should say `ok`. One test is ignored, because `pnpm check:sdk` builds what it reads. The first run compiles the workspace, so it takes about two minutes.

### `pnpm verify:fixtures`

Offline, about 5 s. Hashes and extracts all 16 BEA PDFs in `fixtures/bea/` and compares each hash with the Commerce memo in `fixtures/commerce/postings.json`. It also rechecks the attested-only files, four payroll vintages in `fixtures/labor/`, four hurricane documents in `fixtures/storms/`, five temperature reports in `fixtures/weather/` and Paris's two numbers for each of two days in `fixtures/paris/` (hash and extracted figure), and that BEA's web page for each of the 16 releases (`fixtures/bea-html/`) gives the same two figures as its PDF, real GDP growth and the change in PCE prices. One row per PDF, and every row starts with ✅. The `gdp3q25-updated.pdf` row is an *expected refusal*: the file BEA serves doesn't match the hash Commerce posted, and BEA's server dates it two hours after the posting. Last line, exit code 0:

```
16 PDFs, 15 official postings (GAZT5K7U6TA6EDYLRDULSTMXMLJQP3WN77MCC2Y6FZUTFWKSOYSXWTY2), 14 government-anchored matches, 4 attested-only payroll vintages, 4 storm documents and 9 daily temperatures, 0 unexpected result(s). pdfjs-dist 6.5.438.
```

### `pnpm demo` (testnet)

Needs Rust, the Stellar CLI and network access to Soroban testnet, Horizon mainnet and bea.gov. It takes six to ten minutes, the first one for compiling and longer when testnet is busy, and needs no keys or accounts.

What it does:
1. Builds the eight contracts. On Linux x86_64 they come out byte for byte as the build that `packages/bindings` was generated from. A Mac gives some of them other bytes; the demo says so and goes on, because the interface is the same. It stops at a contract with another interface.
2. Creates random testnet keys in `.keys/` (gitignored, reused on the next run) and funds them through friendbot.
3. Deploys a fresh oracle and market and runs the story in SPEC §2:
   - scans the Commerce account and separates official postings from spam;
   - puts aid for Hurricane Patricia and Hurricane Melissa into a contract, half on the first bulletin and half on the final report, and proposes the four landfall pressures as attested-only. Both first halves are paid out. The second half goes back to the fund after Patricia and out after Melissa;
   - opens three markets on 2026 quarters;
   - issues two GDP-linked notes whose terms differ only in the settlement policy, and opens a swap on the revision between them;
   - opens two markets on Q3 2025, one on the advance estimate that BEA cancelled and one on the first print;
   - puts a SEP-40 price feed on the oracle, deploys Stellar Hedge, another author's market contracts, from the code published on testnet (`fixtures/third-party/`), and asks one question in it on two estimates;
   - sells cover on “Did the US add more than 100,000 jobs in June 2025?”: 33 XLM for 100;
   - rejects an edited PDF;
   - proposes Q2 2026 ADV, Q3 2026 ADV and SECOND, and Q1 2026 ADV, SECOND and THIRD, each hash-checked against Commerce's memo on mainnet;
   - sends four calls that the contracts refuse, so each one stays on the ledger as a failed transaction: a new figure for the advance estimate, signed by all three attestors (`LabelExists`), a proposal with one signature (`ThresholdNotMet`), a bet after the close (`BettingClosed`), and the admin voiding a final figure (`NotDisputed`);
   - marks the Q3 2025 advance estimate as cancelled and proposes BEA's initial estimate, so the first of those two markets voids and refunds, and the second settles YES;
   - proposes the four June 2025 payroll versions (+147K, +14K, −13K, −20K) as attested-only and resolves "Did June 2025 payrolls grow?" under each policy;
   - challenges a value, so its market voids and refunds;
   - settles market A as NO and market B as YES, and pays out;
   - pays both notes, 44 XLM on the first print and 53 XLM on the second estimate, and the swap pays the 9 XLM between them;
   - pays the 100 XLM of cover, because the next jobs figure, +14K, changed the answer;
   - resolves Stellar Hedge's two markets from the feed, NO at 3.4 and YES at 4.3, and pays out;
   - runs `fp verify` twice.

It ends with a `Summary` table, one line per step with an explorer link, and writes every contract ID and transaction hash to `deployments/testnet.json`. Then:
- `pnpm cost-report` reads each transaction's resources and fees back from RPC into `docs/COSTS.md`.
- `pnpm readme` regenerates the tables in `README.md` and `docs/`.

Testnet is reset from time to time; the demo always deploys from scratch, so just run it again.

### `pnpm demo:local`

The same story on a local network, with no testnet dependency for writes. Horizon mainnet is still read for the Commerce memos.

```bash
stellar container start local
```

It needs a running Docker daemon. The network takes about a minute to start; it is ready when this prints `"status":"healthy"`:

```bash
curl -s -X POST -H 'content-type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"getHealth"}' http://localhost:8000/rpc
```

Then:

```bash
pnpm demo:local
```

It writes `deployments/local.json`, which is gitignored. Local runs have no explorer links.

### `pnpm fp verify <commerce-tx | YYYY-MM-DD>`

The independent check. It needs no keys.

1. Reads the posting from Horizon mainnet, which keeps about 13 months. An older one comes from Stellar's history archive, where only the committed postings can be found. A date that they don't have is looked up on Horizon.
2. Downloads the PDF from bea.gov. If bea.gov is unreachable or now serves different bytes, it uses the committed copy and says so.
3. Hashes and extracts the PDF.
4. Compares the estimate, value, release time, extractor ID and Commerce posting with the oracle's stored version. The document's PCE price figure is a series of its own, so it gets a row of its own.

The oracle comes from `deployments/testnet-live.json` if that exists, else `deployments/testnet.json`. Choose another with `--deployment`, skip the oracle with `--no-oracle`, or use only committed files with `--offline`.

On Dec 31, 2026 the live oracle held GDP growth and PCE prices from Q4 2025 on, the four June 2025 jobs figures, November 2026's first one, the landfall pressures of Hurricanes Patricia and Melissa, and daily high temperatures in New York and Houston. Hourly jobs add the figures that the open markets and the open cover wait for. An older posting, such as `2025-08-28`, was never proposed to it, so its oracle row fails and says so; add `--no-oracle` to check only the posting, the PDF and the extraction.

```bash
pnpm fp verify 2026-11-25
```

The long hashes are shortened here:

```
fp verify 1380dc13b6042fd7249a8e86ba6b67dfae1adcc7ceaea9d930fd7c5a9844c7f3
  ✅ Commerce posting  official self-payment with MEMO_HASH, Horizon mainnet, ledger 65667926, 2026-11-25T16:54:50Z
  ✅ Document hash     sha256(https://www.bea.gov/sites/default/files/2026-11/gdp3q26-2nd.pdf) = memo b7531a27…
  ✅ Extraction        SECOND 2026Q3 = 4.3% (value 43), released 2026-11-25T13:30:00Z, bea-gdp-headline/1
  ✅ Oracle record     US_REAL_GDP_SAAR 20263 SECOND attempt 0, GovAnchored, status Final, testnet oracle C…
  ✅ Oracle value      stored SECOND 4.3% released 2026-11-25T13:30:00.000Z; extracted SECOND 4.3%
  ✅ Oracle extractor  stored bea-gdp-headline/1 (sha256 4d27c98f…)
  ✅ Oracle anchor     stored tx 1380dc13…, ledger 65667926, posted 2026-11-25T16:54:50.000Z
  ✅ PCE prices        2.1% in the same document, bea-pce-prices/1; stored in US_PCE_PRICES_SAAR with the same posting, status Final
  result: verified
```

The exit code is 0 when every row passes and 1 otherwise. `pnpm fp verify 2026-10-29` checks the advance estimate (3.4%).

### Other commands

| Command | What it does |
|---|---|
| `pnpm fp markets` | Lists the live deployment's five markets with their state on chain and the oracle's current answer to each question. It works that answer out a second time from the oracle's records (`packages/core/src/policy.ts`) and exits with 1 if the two differ. `--deployment deployments/testnet.json` lists your `pnpm demo` run's five. |
| `pnpm fp settle <id>`, `pnpm fp claim <id> --role bettor-yes` | Settle (anyone may) and claim on your own `pnpm demo` run (`deployments/testnet.json`), signing with its keys in `.keys/`. The demo already settles and claims its markets, so a repeat call is refused by the contract. |
| `pnpm web` | The explorer at http://localhost:5173, with the other uses at http://localhost:5173/more.html. Answers, statuses, notes, markets and most attempts to cheat are simulated calls of the contracts. "Check GitHub's signature" reads the ledger and works the signature out in the browser. Only "Settle it both ways", "Settle a test bet both ways", "Rob both contracts", "Send storm aid", "Open the market", the cover's buttons (buy, settle, collect), "Send it anyway" and the buttons on New York's next high and the next figures (bet, settle, collect) send transactions, on testnet, from accounts the browser makes (PLAN C19, C28, C33, C42 to C48). `?deployment=testnet.json` shows a single deployment file, for example your own `pnpm demo` run. `pnpm build:web` writes a static site to `apps/web/dist`; the copy built from `main` is at https://bilgin-kocak.github.io/first-print/. |
| `pnpm scan` | Rescan the Commerce account on Horizon mainnet and rewrite `fixtures/commerce/postings.json` |
| `pnpm fetch:release-pages` | Download BEA's web pages for the releases in `fixtures/bea/` into `fixtures/bea-html/`. Pages already there are kept unless you add `--refresh`. |
| `pnpm fetch:labor`, `pnpm fetch:storms`, `pnpm fetch:weather`, `pnpm fetch:paris` | Download the attested-only documents: June 2025's payroll figure from the St. Louis Fed's archive (`fixtures/labor/`), Hurricanes Patricia's and Melissa's from the National Hurricane Center (`fixtures/storms/`), temperature reports of Houston and New York from Iowa State University's archive (`fixtures/weather/`), and Paris's highest temperature on two days, from the airport's reports in the same archive and from the climate record of France's weather service (`fixtures/paris/`). Files already there are kept unless you add `--refresh`. |
| `pnpm fetch:evidence [part]` | Refetch what [docs/EVIDENCE.md](docs/EVIDENCE.md) and the explorer quote from other parties: everything, or [one part](#parts-of-fetchevidence). It refuses a source that no longer says what is quoted. Then run `pnpm readme`. |
| `pnpm check:wasm` | After `pnpm build:contracts` on Linux x86_64, prints ✅ when `target/wasm/*.wasm` is byte-for-byte what the committed bindings were generated from. With `--interface`, other bytes with the same interface pass too, as a Mac builds them. |
| `pnpm check:sdk [version …]` | Builds one small contract with nine versions of `soroban-sdk`, the newest release of every major version since 22 among them, and checks that each build gets the right answers from the oracle through [`examples/first_print.rs`](examples/first_print.rs), the file that other contracts copy. Expect ✅ in the last line. The first run takes about four minutes and 1.2 GB in `target/any-sdk/`. |
| `pnpm coverage` | Runs both test suites and counts the lines they reach. It fails if a line of a contract is never run, or if a TypeScript package falls below its floor. The first line of the result should be `✅ contracts: the tests run every line`. It needs `rustup component add llvm-tools` and `cargo install cargo-llvm-cov --version 0.9.4 --locked`. |
| `cargo mutants -j 3` | Breaks the contracts on purpose, in one place at a time, and expects a test to fail each time. It takes about 25 minutes. The last line should have no `missed`: `811 mutants tested in 25m: 730 caught, 81 unviable`; the unviable ones don't compile. It needs `cargo install cargo-mutants --version 27.1.0 --locked`. |
| `pnpm confirmations` | Reads from testnet which runs on GitHub have confirmed how many figures to the two [witnesses](docs/TRUST_MODEL.md#the-witness), and writes the new ones into `deployments/testnet-live.json` and `testnet-open.json`. It needs no key. |
| `pnpm deploy:witness <commit> <deployment file>`, `pnpm deploy:open <commit>` | Deploy a witness that believes `witness.yml` at this commit beside the file's oracle, or a new oracle whose keys are published, with an aid contract and a witness. Neither needs a key of ours. If the second one stops halfway, the same command goes on from there, and `--new` starts over. |
| `pnpm witness` | What `witness.yml` runs: it reads the figures again and has GitHub sign them. It works only inside a job on GitHub. |
| `pnpm build:contracts` | `stellar contract build` into `target/wasm/` |
| `pnpm gen:bindings` | Regenerate `packages/bindings` from the built wasm, only after changing a contract |
| `pnpm vectors` | Rewrite `fixtures/vectors/claims.json` from Rust. TypeScript tests must then reproduce it byte for byte. |
| `pnpm readme [--check]` | Regenerate (or check) the tables in `README.md`, `docs/EVIDENCE.md`, `docs/EXAMPLES.md` and `docs/DEPLOYMENTS.md`, and all of `docs/LIVE_CAPTURE.md`, from `deployments/*.json`, `fixtures/`, `docs/costs.json` and the watch logs. Each table stands between two `generated:` markers. The text around it is written by hand. |
| `pnpm lint` | Prettier's check, ESLint with the rules that know the types, and `tsc --noEmit` for the Node and web projects. `pnpm format` formats the files, and `pnpm typecheck` runs only the last part. |
| `pnpm watcher match <memo or transaction>`, `pnpm watcher extract <pdf>` | One step of the pipeline by itself: find the BEA document with this hash (`--online` also searches bea.gov), or read the growth figure in a PDF |

### Parts of `fetch:evidence`

| Part | What it reads | Into |
|---|---|---|
| `markets` | how Kalshi and Polymarket settled GDP, how much was traded there, and Kalshi's US jobs markets | `fixtures/markets/` |
| `answers` | every question that Kalshi has settled on US jobs and growth, and the estimates that followed, from the St. Louis Fed's archive of past versions | `fixtures/markets/revised-answers.json` |
| `terms` | what the terms behind most of Kalshi's trading and the rules of Polymarket's most traded events say about later revisions | `fixtures/markets/revision-rules.json` |
| `weather` | what is bet on the weather, how often the official high of a day in 20 US cities changed after it was given, and what Kalshi had paid on those days. It takes about ten minutes, because Kalshi limits the requests. | `fixtures/markets/weather.json` |
| `rules` | the US Treasury's rule and the inflation index names in FpML's list. The Bureau of Labor Statistics' guide there was read in a web reader instead, because bls.gov refuses scripts. | `fixtures/rules/` |
| `storm` | the terms of the bonds that paid Mexico and Jamaica by a hurricane's pressure, what they paid, and what aid people have got on Stellar | `fixtures/cases/` |
| `landfalls` | the first and the final pressure of every major hurricane that came ashore since 2015. A first run downloads 500 MB. | `fixtures/cases/landfalls.json` |
| `correction` | what the US did about its bonds and its pensions when it corrected its price index in 2000 | `fixtures/cases/` |
| `feeds` | every round of Chainlink's US GDP feed, and the 2023 runs of an Ethereum contract that a BEA revision threw off | `fixtures/feeds/` |
| `contracts` | Stellar Hedge's published code, by contract ID | `fixtures/third-party/` |
| `stellar` | what the Stellar Development Foundation quoted as uses for Commerce's postings, how much government debt has tokens on Stellar, who publishes prediction markets, insurance or disaster aid for it on GitHub, and what Chainlink's feeds there cover | `fixtures/markets/stellar-demand.json` |
| `paris` | what Polymarket paid on after two evenings on which the thermometer at a Paris airport jumped, what France's weather service has on record for them, and on how many other days the airport's reports and that record disagree | `fixtures/markets/paris.json` |
| `open` | Kalshi's markets on the questions ours ask about the next figures. It works until those close in January 2027. | `fixtures/markets/kalshi-open-questions.json` |

## Environment variables

None are required, and none hold secrets. Each one and its default is in [.env.example](.env.example). Nothing reads a `.env` file, so export a variable in your shell to change it. The most useful ones:
- `WRITE_NETWORK=local` points every write at a local network.
- `FP_KEYS_DIR` moves the generated keys.
- `FP_DEPLOYMENT` picks a deployment file.

The live deployment derives its keys from `FP_MASTER_SEED`, which exists only as a GitHub Actions secret (`.github/workflows/live.yml`).

## GitHub Actions

| Workflow | Runs when | What it does |
|---|---|---|
| `ci.yml` | on a push to `main`, unless only the records of live runs changed, and on pull requests | formatting, lints and tests in both languages, `pnpm coverage`, the contract build, the offline checks, `pnpm demo:local`, three minutes of fuzzing. Any of them can fail the run. |
| `mutants.yml` | the contracts, their tests or their toolchain change | `cargo mutants`, in three parts. It fails if a mistake in a contract goes unnoticed. |
| `attest.yml` | the contracts or their toolchain change | builds the contracts and has GitHub sign the hash of each wasm. The README shows how to check the live oracle's code against it. |
| `sdk.yml` | the file that other contracts copy, the oracle or its toolchain change | `pnpm check:sdk` |
| `web.yml` | the site or its data change | tests the explorer, builds it and publishes it, beside the scripts of the last day's builds |
| `rehearsal.yml` | by hand | follows this file on a clean Linux machine, on a clean Mac and in the dev container: installs, runs the tests, the offline checks and `pnpm fp verify`, then `pnpm demo` on testnet |
| `live.yml` | `ops/live/request.json` changes | runs one action on the live deployment, with keys derived from the secret, and commits the result. The actions are listed at the top of the file. |
| `watch.yml` | `ops/live/watch.json` changes, or by hand | the live watch, in shifts, until its end date. It reads the deployment file once at its start, so restart it after a live action. |
| `witness.yml` | another workflow calls it, ours or [one in any repository](docs/EXAMPLES.md#confirm-the-numbers-from-your-own-github-account) | reads the figures again from their documents, has GitHub sign them, and shows the signature to the witness. The contracts believe this file at one commit only, so a change here doesn't reach them. |
| `confirm.yml` | four times a day, when it changes, or by hand | calls `witness.yml` for the live witness and for the one of the oracle whose keys are public, and commits what they confirmed |
| `due.yml` | hourly from Dec 28 to 31 and in the week after each release in `fixtures/schedule/next.json`, or by hand | records the figures that the open markets wait for, settles those markets, and commits when something changed |
| `weather.yml` | hourly from 20:20 to 11:20 UTC in the season that `ops/live/weather.json` names, or by hand | records the weather service's reports of New York's high, settles the markets that wait for them, opens the next days' markets, and commits when something changed |

`live.yml`, `watch.yml`, `due.yml`, `weather.yml` and `confirm.yml` commit through `scripts/ci/commit-results.sh`. A push made by a workflow doesn't start another one, so the script asks `web.yml` to publish a changed deployment file.

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| `target/wasm/fp_oracle.wasm is …, the bindings were generated from …` | Another platform than Linux x86_64, or a different Rust or Stellar CLI version, built the contracts. On a Mac, use `pnpm check:wasm --interface`. Otherwise use the pinned versions (`rustup toolchain install`, `stellar --version` = 30.0.1). Run `pnpm gen:bindings` only if you changed a contract on purpose. |
| friendbot errors or `account not found` on testnet | Testnet was reset or friendbot is rate-limiting. Wait a minute and rerun `pnpm demo`; it starts from scratch. |
| `HostError: Error(Storage, MissingValue)` | The contract isn't on this network. Testnet was reset after the deployment file was written, or the file belongs to another network. Run `pnpm demo` for a new one. |
| `stellar container start local` can't pull the image | Docker Hub rate limit. Retry later or `docker login`. |
| `fp verify` shows `bea.gov unreachable` or `bea.gov answers HTTP 404` | bea.gov can say 404 about a file that it had before, for a minute or for hours: on Dec 31, 2026 it was the 4.3% report of Nov 25. The check asks six times, then uses the committed PDF and says so. It still compares that file's hash with Commerce's memo. |
| Horizon 404 for an old posting | SDF's Horizon keeps about 13 months. `fp verify` reads an older posting from the history archive instead. |
| `pnpm cost-report` fails with `NOT_FOUND` | RPC keeps transactions for about 7 days. Run it soon after `pnpm demo`. |
| CI fails on `pnpm readme --check` | A deployment file changed without regenerating the tables. Run `pnpm readme` and commit. |

## Repo conventions for coding agents

- **Layout:**
  - `contracts/oracle`, `contracts/market`, `contracts/feed` and `contracts/witness` are Soroban contracts; `crates/fp-types` holds the shared types and the claim encoder, and `crates/fp-testkit` what only tests need: keys, signed claims and a second policy model. The feed shows one of the oracle's series through SEP-40, Stellar's draft standard for price oracles. The witness passes on the oracle's answers, but only those that GitHub has confirmed.
  - `examples/first_print.rs` is the oracle's interface in one file, for other authors to copy. `examples/ask.mjs` asks from JavaScript.
  - `examples/aid`, `examples/note`, `examples/swap` and `examples/cover` are consumer contracts that read the oracle through that file: aid in parts that wait for different figures, a GDP-linked note that `pnpm demo` issues twice, a swap on the revision between two estimates, and cover that pays when a revision changes an answer. The README and [docs/EXAMPLES.md](docs/EXAMPLES.md) quote the part between their `readme` markers, so run `pnpm readme` after changing one.
  - `packages/core` is the TypeScript mirror: constants, claim encoding, policy, extractor and the Commerce filter.
  - `packages/chain` handles network, keys, transactions and deployment files; `packages/bindings` holds the generated clients.
  - `apps/watcher`, `apps/cli` (`fp`) and `apps/web` are the applications.
  - `scripts/` holds the programs behind `pnpm …`; [scripts/README.md](scripts/README.md) says which file is which. `ops/` holds the requests and logs of the live deployment ([ops/README.md](ops/README.md)).
- **Never fabricate** data, transaction hashes, contract IDs or results.
  - `deployments/*.json` are written only by scripts from submitted transactions.
  - The tables in `README.md` and `docs/` are generated by `pnpm readme`. `scripts/docs/documents.ts` lists which blocks belong to which document.
  - Fixtures record their source URL and retrieval time.
- **Fail closed.** If a hash doesn't match, a title is unknown or a headline is ambiguous, refuse. Never guess a value.
- **No secrets in the repo.** Keys go in the gitignored `.keys/` or come from the `FP_MASTER_SEED` Actions secret. Only `.env.example` is committed.
- **Tests first for error paths.** Every contract error has a test. A change to the claim bytes must keep Rust and TypeScript in step through `fixtures/vectors/claims.json`.
- **After a contract change:**
  1. `pnpm build:contracts`
  2. `pnpm gen:bindings`
  3. `pnpm check:wasm`
  4. `pnpm test:rust`
  5. `pnpm test`
- **Before pushing:** `pnpm lint`, `pnpm test`, `cargo fmt --all --check` and `cargo clippy --workspace --all-targets -- -D warnings`.
- **Commits** are small and conventional (`feat(oracle): …`, `fix(cli): …`, `docs: …`).
- **Scope** stays tight: no token, DAO, AMM, bridge or chat UI.
