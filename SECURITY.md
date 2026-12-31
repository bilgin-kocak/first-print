# Security

First Print runs on Stellar's **testnet** and holds no real money. Its contracts have had no outside audit.

## Report a problem

Open an [issue](https://github.com/bilgin-kocak/first-print/issues/new). Because no funds are at risk, it can be public. Say which contract, command or page it is about and how to repeat it.

These would be security problems:

- A stored version can be changed or deleted, or one estimate gets two versions that both count.
- A signature made for one network, oracle or attempt is accepted for another.
- The market, the aid, the note, the swap or the cover pays out more than it holds or pays the same person twice, or one side can keep the other from being paid.
- A document gets attested although its hash doesn't match or its text is ambiguous.
- The witness answers with a number that no run of the named code on GitHub has confirmed.
- `fp verify` or the site says that something was checked when it wasn't.

These are known, and [docs/TRUST_MODEL.md](docs/TRUST_MODEL.md) describes them: one operator holds the attestor keys and the admin key, the admin alone rules on disputes, and the contracts can't read Stellar mainnet, so they rely on the attestors for Commerce's posting. The attestors' keys of one oracle, in [`deployments/testnet-open.json`](deployments/testnet-open.json), are published on purpose.

## What guards against mistakes

- **The rules of the oracle** are checked over random sequences of calls, by a property test in every `pnpm test:rust` and by a fuzzer in CI.
- **A mistake in a contract fails a test.** [A tool](.github/workflows/mutants.yml) breaks the contracts on purpose, in 730 ways, one at a time, and the tests have to notice each of them. Five more changes would alter nothing that a test can see, and [`.cargo/mutants.toml`](.cargo/mutants.toml) says why.
- **The claim and the policies** exist in Rust and in TypeScript, and both must give the results in [`fixtures/vectors/`](fixtures/vectors).
- **The offline proof can fail.** The tests damage a copy of the documents, one file at a time, and expect `pnpm verify:fixtures` to notice.
- **The keys aren't the last word.** GitHub reads the figures again from their documents, and [a contract of ours](docs/TRUST_MODEL.md#the-witness) answers only with what it has confirmed.
- **The deployed code can be traced.** GitHub builds the contracts and signs the hash of each wasm ([how to check](README.md#check-that-the-live-oracle-runs-this-code)).
- **Dependencies are pinned**: exact versions, committed lockfiles, and GitHub Actions by commit.

## Keys

The live deployment's keys come from one secret, which is stored in GitHub Actions and in no file here. Everything else makes its own testnet keys when it runs and keeps them in `.keys/`, which git ignores.

## Known advisories

`cargo audit` names two packages, `crypto-bigint` ([RUSTSEC-2026-0387](https://rustsec.org/advisories/RUSTSEC-2026-0387)) and `curve25519-dalek` ([RUSTSEC-2026-0620](https://rustsec.org/advisories/RUSTSEC-2026-0620)). Both come with `soroban-sdk` 30.0.0, for the simulated network that the tests run on. Neither is part of a contract: on Stellar the network itself checks the signatures.

`pnpm audit` named none on December 25, 2026. The Stellar SDK for JavaScript brings `axios`, and `package.json` pins that to 1.22.0, which fixes the two that were open.
