# CampusRelay counterexample ranking

[API](api.md) · [Development](development.md) · [Rust core](../rust/relay-compute/src/lib.rs) · [TypeScript adapter](../apps/api/src/relay/rust.ts)

The rules screen and the `run_rule_verification` tool both reach
`runVerification`. The authenticated `POST /api/v1/relay/verify` route keeps
its existing request and response. The optional Rust module ranks conflicting
pairs in memory. It cannot approve a rule, change a score or write any records.
TypeScript remains the default. The Vite mock uses the synchronous TypeScript
reference implementation and needs no Rust installation.

## Why WebAssembly

| Option | Calling cost | Deployment and failure handling |
| --- | --- | --- |
| N-API addon, for example napi-rs | A native batch can accept typed arrays directly. Heavy work still needs a worker or an asynchronous task. | Requires trusted binaries for each supported OS, C library and CPU, plus native build tooling. An abort can take down the API process. |
| Rust compiled to Wasm | One packed integer batch per report. Encoding and validating results cost more than the calculation on small groups. | The same artifact runs on Node 24 across platforms. No imports, WASI, native addon or service. A trap is catchable in the worker. |
| Sidecar | IPC adds serialization, scheduling and transport overhead. | Process isolation is useful for larger workloads, with an additional lifecycle, resource limits, access controls and failure modes. |

Only the Wasm and TypeScript paths were benchmarked. For a single API process
and a bounded pure operation, Wasm provides portable deployment and a small
failure boundary. The crate has no third-party dependencies. The JavaScript
bridge uses the built-in Node runtime.

## Execution and rollback

Set `RELAY_COMPUTE` on the API server. Never take the mode or module path
from a request. The same deployment can run without the artifact.

| Value | Result |
| --- | --- |
| `ts` or unset | Only TypeScript runs. Unknown values also select TypeScript in the dispatcher. |
| `shadow` | Compare every ranked tuple with TypeScript, including order. Always return the TypeScript report. |
| `rust` | Use validated Wasm indices. Fall back to TypeScript for unsupported batches, missing or incompatible modules, invalid output or a trap. |

Start with `shadow` on representative fictional inputs. Check for mismatches,
fallbacks, timeouts and the extra CPU cost of running both paths. Enable
`rust` only after reviewing parity and measuring the target workload.
Set `RELAY_COMPUTE=ts` and restart the API to roll back. No database changes
or replay are involved.

The [dispatcher](../apps/api/src/relay/compute.ts) publishes
`{ mode, outcome, durationMs }` on Node's `campustalk.relay.compute`
diagnostics channel. It includes no request text, item numbers, credentials or
user identifiers. Subscribe in the API process to inspect shadow runs.
For example, this observer can be loaded with Node's `--import` flag.

```js
import { subscribe } from "node:diagnostics_channel";
subscribe("campustalk.relay.compute", ({ mode, outcome, durationMs }) => {
  console.info(JSON.stringify({ mode, outcome, durationMs }));
});
```

Success outcomes are `ts`, `shadow-match` and `rust`. Investigate
`mismatch`, `unavailable`, `abi`, `bounds`, `malformed`, `invalid-limit`,
`invalid-result`, `trap` and `worker-failed`. A load failure is cached for
the life of that worker. Deploy only the trusted build output and restart after
replacing it. Checking returned indices and distances detects malformed output.
Only shadow comparison checks whether a valid pair was incorrectly omitted.

## Bounds and trust boundary

- The API checks the session and existing Zod contract before queuing a job.
  JSON requests have a 128 KiB limit. The contract allows up to 400 custom
  scenarios or 64 unique target items and limits the rule tree and steps.
- The API starts one worker lazily, with an empty environment (source-mode
  development passes only `TEMP`/`TMP` for the tsx loader cache) and a 128 MiB
  V8 old-generation limit. It runs scenario generation, metrics, candidate
  evaluation, pair selection and any TypeScript fallback. The limit covers
  neither total RSS nor Wasm memory. The worker exits after 15 idle seconds.
- The FIFO admits eight jobs including the running job. A full queue or a
  wait exceeding five seconds at dispatch returns 429. An attempt times out
  after five seconds. If a Rust or shadow worker fails, terminate it and try
  once on a fresh TS worker. A failed TS worker returns 503 and a TS timeout
  returns 504. No synchronous heavy retry runs on the main event loop.
- TypeScript groups scenarios by the exact serialized observations already
  used by the rule engine. It keeps only groups containing both truth values.
  The worker receives the validated input. Wasm gets only counts and item
  numbers interned by exact string equality within the batch. No labels,
  timestamps, observations, user records or actor names cross that boundary.
- At most 400 rows, 128 physical items per row and 4,096 distinct labels
  may enter Wasm. A generated corpus can have 4,289 scenarios, but only
  conflicting groups enter the batch. An oversized batch uses the TS
  implementation without truncating the requested verification.
- Set distance is the number of distinct physical items present on only
  one side. Repetition and order within a physical list do not matter.
  Each group compares its abnormal rows with its normal rows, with at most
  40,000 comparisons overall. Each comparison XORs and counts bits in up to
  64 words of 64 bits. Keep the smallest 12 distances, breaking ties by
  group, abnormal row and normal row in original traversal order. TypeScript
  builds the explanation, hidden differences and suggested check.

### Internal ABI v1

The single-threaded module exports `memory`, `abi_version()`,
`batch_ptr()` (byte offset), `batch_capacity()` (52,001 words) and
`rank_pairs(length, limit)`. The caller writes little-endian unsigned
32-bit words into the fixed 208,004-byte scratch area.

1. Start with the number of labels. A batch without conflicts ends here.
2. For each mixed group, write the positive abnormal and normal row counts.
3. Write the abnormal rows followed by the normal rows. Each row contains a
   length followed by that many label numbers in `[0, label_count)`.
4. Pass the word count and an integer limit from 1 through 12. A successful
   return is the number of four-word tuples written over the input. Each
   tuple is `[distance, group, abnormal, normal]`, with zero-based indices.
   Negative returns mean malformed input (−1), size limit (−2) or invalid
   result limit (−3).

Rust checks lengths, counts and label ranges before indexing. At most
204,800 bytes hold the current group's bitsets. Release builds abort on
panic inside Wasm, which becomes a JS trap without unwinding across the ABI.
The adapter reopens the memory view after the call, checks the result count,
indices, strict order and distances, and returns no raw module errors to
the HTTP client.

## Rebuild and verify

Use the [normal Node setup](development.md) and rustup. The repository pins
Rust 1.101.0, rustfmt, Clippy and `wasm32-unknown-unknown` in
[rust-toolchain.toml](../rust-toolchain.toml). Run from the repository root
with Cargo's default target directory. Once the pinned toolchain is installed,
the crate builds offline.

```sh
cargo fmt --all -- --check
cargo clippy --all-targets --all-features -- -D warnings
cargo clippy --target wasm32-unknown-unknown --all-features -- -D warnings
cargo test --workspace
cargo build --locked --offline --release --target wasm32-unknown-unknown
pnpm --filter @campustalk/api build
node scripts/bench-rust.mjs
```

The loader resolves
`target/wasm32-unknown-unknown/release/relay_compute.wasm` relative to the
repository root in both source and compiled layouts. Keep the emitted
`compute-worker.js` next to `compute.js` under
`apps/api/dist/apps/api/src/relay/`. The benchmark uses the compiled API
and fictional inputs. It does not connect to a database or model provider.

For the API tests, first follow [test isolation](development.md#test-in-isolation)
with a migrated loopback `campustalk_test` database. Require the actual module
in CI so a missing build fails the checks.

```sh
RELAY_REQUIRE_WASM=1 pnpm --filter @campustalk/api exec vitest run \
  tests/relay-engine.test.ts tests/rust-compute.test.ts \
  tests/rust-worker.test.ts tests/rust-routes.test.ts
```

The suite covers both standard datasets, all four binary rules, target sizes
through 64, 250 seeded random batches, a separate exhaustive oracle,
duplicates, Unicode, maximum dimensions, malformed ABI inputs, forced
mismatches, traps, queue pressure, failed workers and a real authenticated
HTTP request. Without a Wasm build or the required flag, only the cross-language
suite is skipped. The fallback and worker tests still run.
