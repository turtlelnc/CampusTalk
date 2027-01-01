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
