# Contributing

[AGENTS.md](AGENTS.md) lists the tools, every command with its output, and the conventions. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) says which file holds which rule.

## Before you push

```bash
pnpm lint && pnpm test && pnpm verify:fixtures && pnpm readme --check
```

```bash
cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && pnpm test:rust
```

`pnpm format` and `cargo fmt --all` format the code. CI runs the same checks, a fuzzer, and the whole demo on a local network. It also runs `pnpm coverage`, which fails if no test reaches some line of a contract. When a contract or its tests change, `cargo mutants` breaks the contracts in one place at a time, and fails if no test notices. [AGENTS.md](AGENTS.md#other-commands) says how to run both.

## Rules that a change has to keep

- **Refuse when unsure.** A document that is unknown, damaged or ambiguous never becomes a figure. Write the test for the refusal first.
- **Both languages agree.** The claim and the policies exist in Rust and in TypeScript. A change to one needs the other, and new vectors (`pnpm vectors`).
- **Records come from transactions.** Only the scripts write `deployments/*.json`, and `pnpm readme` writes the tables in the documents.
- **The live contracts stay as they are.** The committed clients match the code that runs on testnet. A change to the oracle, the market or the feed needs a new deployment. A `///` comment is part of the wasm too, a `//` comment isn't.

## Add a series

The oracle takes any official figure that is published in versions. The contracts don't change, because a series is data: its unit, its decimals, and the names of its estimates in order. `NHC_LANDFALL_MB`, a hurricane's pressure at landfall, is a good one to copy.

1. **Keep the documents.** Put them in `fixtures/` with an `index.json` that gives each one's address, retrieval time and SHA-256, as `scripts/fetch-storms.ts` does.
2. **Write the reader** in `packages/core/src/`, like `nhc.ts`. It returns the figure, the estimate's name and the release time, or a reason for refusing. Its ID ends in a version, such as `nhc-landfall-pressure/2`, and goes into every signed claim. Another rule needs another ID.
3. **Test the refusals:** another document, a missing figure, a figure that is there twice, a changed layout.
4. **Describe the series** in `SERIES` in `packages/core/src/constants.ts`. After registration, the names of the estimates and their order are fixed for good.
5. **Check it offline.** Add the documents to `scripts/fixture-checks.ts`, so that `pnpm verify:fixtures` reads them again.
6. **Register and propose it** as the `storm` action in `scripts/live/figures.ts` does. The admin's `register_series` is one transaction, and every figure is one more.

Without a hash that the agency itself has posted, a series is **attested-only**, and the site and the documents have to say so next to each figure.

## Commits

Small ones, with conventional messages: `feat(oracle): …`, `fix(cli): …`, `docs: …`.
