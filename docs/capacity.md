# Single-server verification

Use one Node 24 API instance, MySQL 8.4 and static web files behind HTTPS. See [operations](operations.md) for configuration, [development](development.md#test-in-isolation) for the test database, and [Rust modes](rust.md#execution-and-rollback) for the optional Wasm artifact. Under Docker Compose, the built API defaults to TypeScript. An operator who builds the module on a trusted machine can mount it read-only to `/srv/target/wasm32-unknown-unknown/release/relay_compute.wasm` and set `RELAY_COMPUTE=shadow` before considering Rust mode.

## Reproduce

1. Create a dedicated loopback MySQL 8.4 database named `campustalk_test`. Apply the migrations with the test URL. Keep production keys, data and integrations out of this environment.
2. Run `pnpm build` and the commands below. The load harness isolates the API worker process and creates fresh synthetic rows. It disables outbound calls in the worker and preserves its rows for inspection. Run one benchmark at a time on an otherwise idle machine.
3. For a constrained profile, place MySQL, benchmark driver and API together in the requested VM or cgroup. Set `CT_CAPACITY_PROFILE` to `1x1`, `2x2` or `2x4` for 1 vCPU and 1 GiB, 2 vCPU and 2 GiB, or 2 vCPU and 4 GiB. The scripts run on Linux, compare the leaf cgroup v2 quota and memory limits with the requested profile and do not verify ancestor limits or MySQL placement. Record profile, kernel, CPU, MySQL version, database restrictions and other services in the test report. On Windows or without cgroup v2, `--check` reports null limits: an unprofiled run is descriptive only and cannot claim a target profile.

```sh
node scripts/capacity.mjs --check
CT_CAPACITY_CLIENTS=8 CT_CAPACITY_SECONDS=60 node scripts/capacity.mjs
CT_SOAK_STREAMS=8 CT_SOAK_SECONDS=60 node scripts/soak.mjs
bash deploy/rehearse-restore.sh
```

The capacity harness warms each endpoint before sampling for 60 seconds by default. It seeds 30 users, one class, 60 duties and 500 tasks with 2 KiB detail entries. Eight clients share a synthetic teacher session, using per-client write targets. The report measures nearest-rank P95 and success rate overall and per endpoint. The sampled gate is P95 ≤ 300 ms and ≥ 99.9% successful requests. The load mixes small authenticated reads and session writes. The harness probes readiness at startup. It excludes model latency, public internet transport and real school workload.

The soak harness reconnects SSE readers and checks ordered replay, expired cursor behavior, shutdown drain, process restart and quarantine of uncertain writes. Increase `CT_SOAK_SECONDS` up to 3600 for a longer run. CPU and RSS samples cover the API worker process. MySQL connection counts are global to the disposable server. A short pass verifies the exercised recovery conditions and leaves long-term memory growth and production availability to separate measurements.

The restore script starts two fresh MySQL data directories without published ports or existing volumes. It checks that the restored dump matches the source after normalizing MySQL’s redundant spelling of the known column character set and that a task event, binary attachment, points entry and learning delivery can be read. Use the benchmark record for exact measured profiles. [Benchmark record](engineering/long-run/BENCHMARKS.md)

Restore rehearsals need bash, a running Docker daemon and a locally preloaded `mysql:8.4` image (`--pull=never` is intentional; record the image digest for an audited run). The capacity and soak scripts use POSIX signals on Linux; Windows runs use the harness IPC shutdown path but still lack cgroup profiling. None of these scripts touch a production database or external school system.
