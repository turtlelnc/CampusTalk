# Performance evidence

Linux x86_64 container with a shared 2 CPU quota and 8 GiB memory limit. Node 24.22.3 and isolated MySQL 8.4.13. Measurements here apply only to the named workload. No external model latency or real school traffic in local fixtures.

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
