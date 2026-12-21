# Rust spacing medians

Site DNA uses the upper median of positive gaps and section padding. The local API can run these two calculations in Rust for 512 through 65,536 samples per calculation. Smaller arrays and arrays above the fixed buffer capacity stay in TypeScript.

## Run locally

With the repository dependencies and Rust installed, run these commands from the root.

```sh
rustup target add wasm32-unknown-unknown
bun run benchmark:wasm
bun run dev:wasm
```

Each Bun command builds the kernel first. The development command sets `STYLENOME_WASM=1` for that session. The API loads the module on the first eligible call and reuses it. Restart after rebuilding. A missing or invalid module fails explicitly when requested. To revert, remove the flag from the environment and any local .env file, then restart with `bun run dev:local`. No stored data changes are needed.

## Read the results

CI writes the comparison to the GitHub Actions job summary. Run `node benchmarks/wasm.mjs --typescript-only` for a baseline without Rust. The comparison reports first-call WASM latency separately. For each fixture it warms both paths, alternates their order for nine timed rounds and reports the median per-call time including copying the input. A ratio above 1 favors WASM. Timing varies by machine and does not gate CI. A wrong backend, changed input or incorrect result fails the check.

The inputs cover repeated spacing tokens, fractional measurements and sorted samples at the lower bound, an odd size and the upper bound. These measurements cover only median selection. They cannot establish an end-to-end scan speedup.
