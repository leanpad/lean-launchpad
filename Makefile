# make          the program: build/launchpad.so (checks every proof first)
# make test     run it in LiteSVM against every check in tests/
# make proofs   what each theorem rests on (no sorry)
# make onchain [PROGRAM=<address>] [URL=…]   is the deployed program this build, the one the proofs are about?
# make verify-image   the image solana-verify builds it in (verify/Dockerfile)
LAKE ?= lake
# the mainnet program
PROGRAM ?= ajnujADvGURve1Vo1uJLcE2X6YLi49aYRJpdrXwpi3D

build/launchpad.so: Launchpad.lean Launchpad/*.lean lakefile.toml lean-toolchain
	$(LAKE) build
	mkdir -p build
	$(LAKE) exe lean-svm build Launchpad.Program Launchpad.entrypoint -o build/launchpad.so
	@if command -v sha256sum >/dev/null 2>&1; then sha256sum build/launchpad.so; else shasum -a 256 build/launchpad.so; fi

test: build/launchpad.so
	cargo run --release --manifest-path tests/Cargo.toml

proofs:
	$(LAKE) env lean scripts/Axioms.lean

onchain: build/launchpad.so
	scripts/onchain.sh $(PROGRAM) $(or $(URL),mainnet-beta)

verify-image:
	docker build -t lean-launchpad-verify verify

.PHONY: test proofs onchain verify-image
