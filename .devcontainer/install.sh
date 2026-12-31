#!/usr/bin/env bash
# Installs in the dev container what AGENTS.md lists under "Prerequisites", and the packages.
set -euo pipefail

version=30.0.1
case "$(uname -m)" in
  x86_64) platform=x86_64-unknown-linux-gnu sha256=48c70074020e09af0a3ebbd2bf62d53c9aec47935e49a112d3cd90fb4e37658f ;;
  aarch64) platform=aarch64-unknown-linux-gnu sha256=145785bb4bfd9711a7af1b4cf13a38ae31034421401a5fed061be35baf01373a ;;
  *) echo "no Stellar CLI is pinned for $(uname -m)" >&2 && exit 1 ;;
esac
# The Stellar CLI needs these two libraries.
sudo apt-get update -qq
sudo apt-get install -y -qq libdbus-1-3 libudev1
curl -sSfL -o /tmp/stellar.tgz \
  "https://github.com/stellar/stellar-cli/releases/download/v$version/stellar-cli-$version-$platform.tar.gz"
echo "$sha256  /tmp/stellar.tgz" | sha256sum -c -
sudo tar xzf /tmp/stellar.tgz -C /usr/local/bin stellar

curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --default-toolchain none
. "$HOME/.cargo/env"
rustup toolchain install

sudo corepack enable
COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm install --frozen-lockfile
