# Performance evidence

Linux x86_64 shared Cloud host observed with 2 vCPU and 8 GiB. No enforceable container cgroup quota was confirmed for the v0.7 run (see [BLOCKERS](BLOCKERS.md)); the measurements below are descriptive and do not validate the 1x1, 2x2 or 2x4 profiles. Node 24.22.3 and isolated MySQL 8.4.13. Measurements here apply only to the named workload. No external model latency or real school traffic in local fixtures.

## v0.5.1 · 44aa9dc

Intel Xeon Platinum 8573C shared host. pnpm build followed by node scripts/bench-rule.mjs in three separate Node processes after browser/build work completed. Single synchronous worker, no I/O or API requests. Each process warms up 20 calls. Nearest-rank samples of 200 groups of 1,000 single decisions and 500 independent calls classifying 181 cases and finding up to 12 pairs. Each returned 12 misplacements, zero false rejections, zero unresolved cases and 12 pairs. First exploratory run during a competing build excluded. Results are descriptive, not production capacity.

| Run | Imports ms | Single mean/group p50 µs per decision | Batch p50 / p95 ms | Batch elapsed / process CPU ms | Process peak KiB |
|---|---:|---:|---:|---:|---:|
|1|126.4|1.52|0.570 / 1.145|342 / 439|63916|
|2|238.8|1.49|0.594 / 1.113|332 / 386|63128|
|3|111.4|1.46|0.582 / 1.861|385 / 457|63032|

Vite entry 499.44 kB (161.12 kB gzip), CSS 31.49 (7.98 gzip). Starting main entry 497.64 (160.49 gzip).

### Task listing baseline on v0.5.1

Node 24, loopback isolated MySQL. The script in scripts/bench-pages.mjs measures 4 concurrent clients issuing 40 authenticated requests each after 4 warm-ups. Each requests 20 of 500 fictional tasks with 2 KiB per task. Before pagination the three runs took 3.126, 3.146 and 2.488 seconds. Nearest-rank P95 values were 140.53, 120.07 and 91.90 ms. Process RSS peaks were 372260, 368368 and 360696 KiB. This measures fetch through JSON decoding in one Node process including the driver and client. No model call.

### v0.6.0 pagination

Same page benchmark after resuming the isolated server. One repeat with the v0.5.1 build produced 124.03 ms P95 at 362800 KiB peak. With database pagination, three runs took 645, 519 and 666 ms total for 160 requests each. P95 values were 25.53, 20.81 and 31.75 ms, with process peaks of 215196, 213908 and 215236 KiB. No failed requests. Retain the bounded query. These numbers include the local client. They do not include school traffic or measure end-to-end UI latency.

### v0.6.0 bundles

Vite build on 86e3dc9. Entry script 463.17 kB (153.59 gzip), main CSS 24.29 kB (6.66 gzip). Additional loads include Relay 44.96 kB JS (13.54 gzip) and 8.67 kB CSS (2.07 gzip), Trace 16.36 kB (6.08 gzip). Measurements compare the HTML entry, exclude later chunks and do not measure interaction time. Initial task rendering is progressive. The browser can still traverse multiple pages for global search. No population-scale latency claim.

## v0.7.0 continuation · 708678f

Linux x86_64, Intel Xeon Platinum 8573C, shared Cloud host observed with 2 vCPU and 8 GiB (enforceable cgroup quota not verified), Node 24.22.3. The compiled API and locked 1.101.0 Rust/Wasm artifact use fictional data. This is one run on the Cloud host. The 1×1, 2×2 and 2×4 profiles require a separately constrained runtime.

`node scripts/bench-rust.mjs` warmed each mode five times. It required matching reports and verified that the worker entered the requested mode. Ranking timings include data packing and output validation in the Wasm path. Worker timings include verification and transport. P95 is nearest rank.

| Batch | Samples per mode | Scenario pairs | TS ranking P95 | Wasm ranking P95 | TS worker P95 | Shadow worker P95 | Wasm worker P95 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Equipment fixture, 181 cases | 100 | 12 | 0.1223 ms | 0.2752 ms | 15.4329 ms | 3.3785 ms | 4.2328 ms |
| Dense fixture, 400 cases | 50 | 40,000 | 62.8422 ms | 0.8100 ms | 92.8855 ms | 135.9532 ms | 11.7821 ms |

The Wasm file was 19,739 bytes, the first Wasm load took 32.09 ms and peak Node process RSS was 282,400 KiB. The dense batch benefits from the bounded Rust bitset implementation. The standard case ranking is sub-millisecond in either mode, and the complete worker timings come from one run in a shared environment; fixed mode ordering and a small warm-up make the TS worker tail sensitive to cold-start/order noise, so treat cross-mode worker timings as descriptive. TypeScript remains the default and Rust is opt-in.

### Loopback API capacity

`node scripts/capacity.mjs` used MySQL 8.4.13, pool limit 5, 8 concurrent clients, 96 warm-up requests, six authenticated routes, and a fixture of 30 users, 1 class, 60 duties and 500 task documents with 2 KiB details. The 60-second sample completed 14,219 requests at 236.77 requests/s with zero failures. P50, P95 and P99 were 29.72, 67.37 and 99.49 ms.

| Route | Requests | P95 |
| --- | ---: | ---: |
| Current session identity | 2,370 | 40.80 ms |
| Class list | 2,371 | 52.96 ms |
| Class details | 2,372 | 78.63 ms |
| Class duties | 2,370 | 71.36 ms |
| Task page | 2,368 | 53.12 ms |
| Session title write | 2,368 | 74.23 ms |

Sampled peak API RSS was 297,832 KiB. API process CPU was 65.82 CPU-seconds and MySQL reported up to six global connections. These results cover only the named loopback routes and fixture workload on the 8 GiB host.

### SSE and restart

`node scripts/soak.mjs` opened eight streams for 60 ticks on the same profile. It received 480 ordered events and exercised 118 reconnects. The graceful drain took 325 ms and the two scoped restarts took 655 and 644 ms. The harness marked four tasks interrupted, quarantined two uncertain writes, rejected four renewed approvals, preserved the existing receipt, returned 410 for the expired cursor and recorded zero duplicate terminal events. API peak RSS was 116,916 KiB for the initial worker before restart; the current harness also samples restarted workers. The short sample is a recovery regression and leaves long-duration stability unverified.

## CampusEconomy · 2027-01-02

Linux x64 Xeon Platinum 8573C, 2 CPU quota, 8 GiB cgroup, Node 24.22.3, MySQL 8.4.13 loopback, compiled JS. Synthetic only. After pnpm build use the isolated database in development.md for capacity and soak. No model calls, token usage or paid latency measurements.

- `node scripts/capacity.mjs` at 7215388. One classroom, 30 users, 60 duties, 500 tasks, no trial snapshots. Eight clients for 60 seconds, 112 warmups excluded. The harness sorts measured calls per endpoint and combined. Across seven routes 15,746 requests, zero errors, P50/P95/P99 24.93/65.15/94.58 ms. Economy 2,249 calls, 51.83/84.80/131.91 ms. Process CPU 126.72% of one core, RSS 117484 to 300780 KiB, peak global database connections 6. A prior run before the final ranking change had 15,945 requests, zero errors and 66.92 ms overall P95. No claim of a speedup. Add dense proposal data and run for hours before drawing memory or small-server conclusions.
- `node scripts/soak.mjs` on the unchanged runtime. 60 ticks, 8 streams, 480 events, 118 reconnects, 0 duplicate terminal events. Restart samples 547 and 666 ms, 4 interruptions, 2 quarantines, 4 blocked reapprovals, preserved receipt and 410 for expired cursor. Short smoke only.
- `node scripts/bench-economy.mjs` uses 24 paired runs, 30 warmups then 500 iterations per path, one changed activity. Full mean/P50/P95 0.437/0.379/0.685 ms for 48 nodes. Incremental 0.236/0.205/0.366 ms for one recomputed node. Zero mismatches. Peak RSS 66616 KiB. The benchmark excludes SQL and model latency. With monitor time swept from 5 to 40 minutes, the 25-minute case favors central review by savings alone and the duplicate-list option under fairness. In 181 generated scenarios the scan policy falsely passed 12, the physical check 0. A hypothetical immediate award gives 10 before verification, the transfer case withholds all 10. This policy comparison is distinct from the MySQL ledger tests.
- `node scripts/bench-rust.mjs` checked TS, shadow and Wasm parity, including the JS bridge. Default 12 pairs, 100 samples, TS/Wasm ranking P95 0.0746/0.6581 ms. Dense 40,000 pairs, 50 samples, 37.3459/1.1057 ms. Worker P95 TS/shadow/Rust 3.9852/7.6378/5.3249 ms and 70.2511/84.9642/9.3003 ms respectively. Peak RSS 278576 KiB. Shared cloud host, five warmups, ordered samples. Keep the TS default.
