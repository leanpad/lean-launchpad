#!/bin/sh
# Deploy build/launchpad.so.
#
#   CLUSTER=devnet DEPLOYER=~/.config/lean-launchpad/devnet-deployer.json \
#   PROGRAM_KEYPAIR=~/.config/lean-launchpad/devnet-program.json scripts/deploy.sh
#
# DEPLOYER pays the rent and becomes the upgrade authority. PROGRAM_KEYPAIR fixes the program's address.
# Both are files outside the repo; nothing here prints a private key.
# Needs Solana CLI 4.x (sBPF v3): SOLANA defaults to tools/agave-4.4.2/bin/solana.
set -eu
cd "$(dirname "$0")/.."
SOLANA=${SOLANA:-tools/agave-4.4.2/bin/solana}
: "${CLUSTER:?devnet or mainnet-beta}" "${DEPLOYER:?keypair file}" "${PROGRAM_KEYPAIR:?keypair file}"

[ -s build/launchpad.so ] || { echo "build/launchpad.so missing: run make" >&2; exit 1; }
"$SOLANA" --version | grep -q '^solana-cli 4\.' || { echo "needs Solana CLI 4.x for sBPF v3" >&2; exit 1; }

PROGRAM=$("$(dirname "$SOLANA")/solana-keygen" pubkey "$PROGRAM_KEYPAIR")
SIZE=$(wc -c < build/launchpad.so | tr -d ' ')
RENT=$("$SOLANA" rent "$((SIZE + 45))" -u "$CLUSTER" | sed -n 's/^Rent-exempt minimum: //p')
echo "program  $PROGRAM"
echo "binary   build/launchpad.so, $SIZE bytes, sha256 $(shasum -a 256 build/launchpad.so | cut -c1-64)"
echo "rent     $RENT for the program data (and as much again, briefly, for the upload buffer)"
echo "deployer $("$SOLANA" address -k "$DEPLOYER"), balance $("$SOLANA" balance -k "$DEPLOYER" -u "$CLUSTER")"

# The upload buffer's keypair is made here, silently, so the CLI never prints a seed phrase for it.
# The buffer's authority is the deployer; the file only lets a stopped deploy resume.
TMP=$(mktemp -d) && chmod 700 "$TMP"
trap 'rm -rf "$TMP"' EXIT
"$(dirname "$SOLANA")/solana-keygen" new --no-bip39-passphrase --silent -o "$TMP/buffer.json" >/dev/null 2>&1

"$SOLANA" program deploy build/launchpad.so \
  --program-id "$PROGRAM_KEYPAIR" --buffer "$TMP/buffer.json" --keypair "$DEPLOYER" --upgrade-authority "$DEPLOYER" \
  -u "$CLUSTER" --with-compute-unit-price 1000 --use-rpc

"$SOLANA" program show "$PROGRAM" -u "$CLUSTER" -k "$DEPLOYER"
echo "If a deploy stops halfway, its buffer keeps the rent: list with"
echo "  $SOLANA program show --buffers -k $DEPLOYER -u $CLUSTER"
echo "and recover with: $SOLANA program close --buffers -k $DEPLOYER -u $CLUSTER"
