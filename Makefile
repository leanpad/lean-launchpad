# make          the program: build/launchpad.so (checks every proof first)
# make test     run it in LiteSVM against every check in tests/
# make proofs   what each theorem rests on (no sorry)
LAKE ?= lake

build/launchpad.so: Launchpad.lean Launchpad/*.lean lakefile.toml lean-toolchain
	$(LAKE) build
	mkdir -p build
	$(LAKE) exe lean-svm build Launchpad.Program Launchpad.entrypoint -o build/launchpad.so
	shasum -a 256 build/launchpad.so

test: build/launchpad.so
	cargo run --release --manifest-path tests/Cargo.toml

proofs:
	$(LAKE) env lean scripts/Axioms.lean

.PHONY: test proofs
