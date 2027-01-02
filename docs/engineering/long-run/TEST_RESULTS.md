# Verification log

PASS, FAIL, SKIPPED, BLOCKED and NOT RUN refer to a named revision and command. Baseline main CI [53198392029](https://github.com/turtlelnc/CampusTalk/actions/runs/53198392029) PASS. Local frozen install, generate, migrate and contract PASS, no generated diff. New code pending test.

### S1

Baseline pnpm test passed 96 API and 13 web cases. pnpm build passed. Three new access / workflow tests failed on the original implementation and the duplicate create test returned two distinct ids. With class transactions and request ids, pnpm contract, pnpm typecheck and pnpm test passed (100 API, 13 web). The database was loopback MySQL 8.4.13 using campustalk_test and fictional accounts. Model responses were fixtures.

### S2

Two concurrent settlements originally returned a 409 and the same 205-point fixture showed only 200 points. After locking, full-history aggregation and append-only disputes, 52 focused checks and typecheck passed. Removing global test-table deletes exposed an assertion assuming exactly one public sample. The fixture now asserts the new sample is present and **every** external result is public even with pre-existing samples. The repeated route suite passed alongside the deliberately failing recovery regression in S3.

### S3 recovery

Concurrent startup originally failed with CONFLICT in save during the second scan. After keyset paging, locking and status recheck, two scans across 53 tasks yielded exactly 53 interruption events and no external writes. pnpm test passed 103 API and 13 web checks. pnpm typecheck passed. Additional transport and contract checks follow.

### v0.5.1 · application 44aa9dc

- PASS frozen pnpm install, pnpm generate, pnpm migrate (isolated MySQL 8.4.13), pnpm contract, pnpm lint (nonblocking Biome warnings), pnpm typecheck, pnpm test (108 API including MySQL and provider fixtures, 13 web), pnpm build, pnpm e2e (22 Chromium tests against the local mock), pnpm audit --audit-level high. Rechecked access fixes with the same test counts. CI and final revision recorded separately after merge.
- PASS local upstream integration with fictional accounts. Run pnpm --filter @campustalk/api exec tsx tests/campus-smoke.ts /path/to/MES-Homework /path/to/MES-MoralScore. Tested checkouts 34af5ce6 and bba4fd6. Read MC overview and student, reviewed MSH evidence, 9 records, 0 on replay, +3 in week four, +0.5 rate change, and a three-question receipt after approval. No production service or real school data accessed.
- NOT RUN live paid provider models, real schools and physical ARM64.

### Published v0.5.1

[PR #23](https://github.com/turtlelnc/CampusTalk/pull/23) and [CI 53201726531](https://github.com/turtlelnc/CampusTalk/actions/runs/53201726531) passed. The captured PR diff matched 51 files (+3375, −737) at 9976554 over 2eebf6e. The merge had an identical tree, [main CI 53202162374](https://github.com/turtlelnc/CampusTalk/actions/runs/53202162374) passed. [Release](https://github.com/turtlelnc/CampusTalk/releases/tag/v0.5.1) verified with the tag on c7cb274d011adf556086134669e1c52186736a9cf9c0249114de1268d18023db.

### U1 module split and query bounds

The resumed test database had stopped. Initial pnpm migrate failed to connect. Restarted the existing isolated MySQL process and repeated migrate successfully. Typecheck and 19 Relay route tests passed after extracting domain modules at eb4c189. The API build and 29 gateway cases passed with new tests for equal timestamps, deleted records and scoped cursors.

## v0.6.0 · 86e3dc9

2027-01-02, Node 24.22.3, pnpm 10.34.10 and loopback MySQL 8.4.13. PASS frozen install, generate, migrate, contract, lint (33 API warnings, 144 informational diagnostics), typecheck, test (109 API across 11 files and 15 web across 3 files), build and audit at high (no known vulnerabilities). The CI drift check compares generated YAML against git. Build emits existing dependency annotation warnings.

- PASS pnpm e2e, 25 Chromium tests with Mock HTTP. Earlier failures exposed a stale settings selector and a focus loss during lazy loading. Replaced the selector with an accessible name, scoped suspense and restored focus before paint.
- PASS pnpm e2e:live, 3 browser tests against Express/MySQL with generated fictional users. Resolved a class selection race exposed by the second classroom. A deactivated member no longer sees the class after refresh. Replayed evidence review, settlement, appeal and reversal, then a separate two-group adoption with 8 synthetic person-minutes saved.
- Browser inspection and an ad hoc axe-core 4.11.1 scan against the mock on sign-in, home, settings, duties, rules, proposals, ledger and task center. Desktop zh-CN light 1366, English dark phone 375, zh-TW light 320. No reported axe violations or document overflow across 24 states. These samples do not certify WCAG compliance. See [illustrations](../../design.md#workspace-and-class-navigation).
- PASS local upstream smoke with `pnpm --filter @campustalk/api exec tsx tests/campus-smoke.ts /tmp/ct-hw /tmp/ct-mc`. Real local upstream applications, fictional data. MC overview and student, MSH 9 records, 0 replays, 3 additions, +0.5 confirmed rate change, 3-question receipt and isolated upload. Real schools and paid model calls NOT RUN.

## v0.7.0 continuation · 610efbb and 708678f

- PASS Node 24.22.3, pnpm 10.34.10, frozen install, Prisma generate and all four migrations on isolated loopback MySQL 8.4. The reviewed migration adds three learning tables and their indexes and foreign keys.
- PASS `pnpm contract`, generated OpenAPI drift check, lint with nonblocking Biome diagnostics, typecheck and build. The web entry is 483.20 kB (160.73 kB gzip). The lazy learning entry is 28.80 kB (9.70 kB gzip) and the Relay entry is 68.32 kB (20.48 kB gzip).
- PASS `RELAY_REQUIRE_WASM=1 pnpm test` at 610efbb, 155 API tests across 18 files and 15 web tests across 3 files. The follow-up at 708678f passed the six learning tests and an API rebuild. The pre-continuation API baseline was 154 passes. A run during the Docker image build exhausted host disk space. The same suite passed after removing task-generated build cache and preserving the test database.
- PASS `pnpm e2e:live`, five Chromium scenarios on Express/MySQL. These cover scoped feedback with a second class, unread state, revision evidence, a mobile parent asking about the linked child, same-session revocation, duties, points and appeal reversal, class membership, rule simulation and adoption after independent trials.
- PASS `pnpm e2e`, 25 mock Chromium cases, including tab-order and 320 px overflow checks. The initial concurrent run hit a timeout and expected the former fourth tab at End. Serial reruns passed with the five-tab layout. Live screenshots and localized UI checks are linked in [design](../../design.md#learning-and-rule-simulation).
- PASS `pnpm audit --audit-level high`, no known vulnerabilities reported. PASS locked Rust 1.101.0 format, native and Wasm-target Clippy, three crate tests and offline release Wasm build. Native Docker build in Cloud needed the managed proxy CA passed as a BuildKit secret via a temporary copy of the Dockerfile. The application build succeeded in that configuration.
- NOT RUN live school or paid model traffic and physical ARM64. See [benchmark evidence](BENCHMARKS.md) and [release evidence gaps](BLOCKERS.md).

### Capacity and restore

PASS on the 2 vCPU, 8 GiB Cloud host. The 60-second API sample recorded 14,219 requests, zero failures and 67.37 ms P95. The SSE run delivered 480 events and exercised 118 reconnects and process recovery. See [reproducible measurements](BENCHMARKS.md). These are synthetic workload results.

PASS `bash -n deploy/rehearse-restore.sh` and the isolated Docker/MySQL 8.4.13 restore at e1006cd. The initial checksum comparison failed because MySQL reprinted 120 column declarations with an explicit character set already implied by their collation. The fix normalizes that exact declaration for comparison and preserves the data and the rest of the schema in the checksum. The repeated run matched the normalized source and target, restored 21 tables and checked an event and its binary attachment, a learning recipient and a points entry.

### Enlarged-text reflow

GitHub CI passed at 5cc2cad before the final reflow fix. The follow-up checked simulator results at 320 CSS px with both Simplified Chinese and English at normal and 125% text size in dark mode with reduced motion. The first pass found that legacy table headers forced one line at English and enlarged Chinese sizes. Wrapping simulator table headers and fixing column widths constrained all four samples to 320 CSS px. The updated keyboard/mobile scenario and the new English enlarged-text Playwright regression both passed locally.

### Independent PR #25 audit replay (2027-01-02)

- Baseline reviewed: PR #25 head `dae99af` (OPEN draft) against `main` `81a5867`. GitHub check `verify` / run `53275457469` succeeded for that head; this is external metadata, not a substitute for the local replay below.
- Environment: Windows 11 x64, Node 24.22.3, pnpm 10.34.10, MySQL 8.4.0 on a fresh isolated loopback data directory (port 3316), Rust 1.101.0, Playwright Chromium 1260. No Docker/cgroup v2 or real school/model credentials were present.
- Local post-fix replay: `pnpm contract`, `pnpm lint` (API 44 warnings / 303 infos, 0 errors; web clean), `pnpm typecheck`, `RELAY_REQUIRE_WASM=1 pnpm test` (API 19 files / 163 tests, web 3 files / 16 tests), `pnpm build`, `pnpm e2e` (27 passed), `pnpm e2e:live` (5 passed), `pnpm audit --audit-level high` (no known vulnerabilities).
- Rust: `cargo fmt --all -- --check`, native and wasm32 Clippy with `-D warnings`, `cargo test --locked --workspace` (3 passed), and offline release Wasm build (19,739 bytes) all passed.
- Isolated upgrade/restore rehearsal without Docker: all four migrations applied to a new database; legacy v0.6 schema rows preserved after adding the v0.7 migration; source/restored dumps differed only in MySQL's redundant column character-set spelling and matched after the documented normalization (SHA-256 `e81ddebe…`), 21 tables, attachment bytes `00FF1234`, learning recipient, points and audit rows preserved; orphan foreign-key and duplicate-recipient inserts were rejected (1452/1062).
- Unprofiled Windows dev host only: `node scripts/capacity.mjs` completed 40,416 requests, 0 failures, P50/P95/P99 11.89/19.95/24.87 ms, 673.47 req/s, peak API RSS 407,516 KiB, peak MySQL connections 6; host reports 16 logical CPUs / 16,123 MiB and null cgroup limits. `node scripts/soak.mjs` delivered 480 events with 118 reconnects, drain 349 ms, restarts 1,358/1,379 ms, 4 interrupted tasks, 2 quarantined writes, 4 blocked re-approvals, receipt preserved, expired cursor 410 and 0 duplicate terminal events. `node scripts/bench-rust.mjs` ran with Wasm 19,739 bytes; dense ranking P95 TS 47.56 ms vs Wasm 0.75 ms (descriptive single run).
- Full commands, failures and limits are recorded in the Chinese audit report at `docs/engineering/reviews/PR25_TEST_RESULTS.md`. Target profiles (1x1/2x2/2x4), Docker restore script, real MSH/MC, paid models, physical screen-reader/AT and real school UAT remain NOT RUN and are release gates.

## 0.8.0 · local synthetic verification · 2027-01-02

Code and harness `7215388` on Linux x64, Node 24.22.3, pnpm 10.34.10, MySQL 8.4.13 and system Chromium. No production records or external accounts.

- PASS `pnpm install --frozen-lockfile`, `pnpm generate` and `pnpm contract`. Fresh upgrade from the four #26 migrations to five, then no pending migrations. A separate native mysqldump restore of synthetic test data preserved 24 economy records. CHECKSUM TABLE matched on both EconomyRecord (728127641) and PointLedger (1959881327).
- PASS `pnpm lint` (53 API warnings, 328 informational messages), `pnpm typecheck`, `RELAY_REQUIRE_WASM=1 pnpm test` (API 171 in 20 files, Web 16 in 3), `pnpm build` and `pnpm audit --audit-level high`. The dependency scan reported no known vulnerabilities.
- PASS `pnpm e2e` with 31 mock cases including the three locales, keyboard, 320 px and 200% text, simulation and failed request recovery. PASS `pnpm e2e:live` with 5 local Express + MySQL cases including two-group approval, hypothetical comparison without a write, correction, lost eligibility, roster changes, learning and appeals. The first browser run was interrupted during version edits. Scope selectors to the trial panel because study fields have matching names. After submitting a correction wait for the comparison form to close before inspecting the persisted report. The final complete runs passed without retries.
- PASS `cargo fmt --all -- --check`, `cargo clippy --locked --workspace -- -D warnings`, Clippy all-targets/all-features and Wasm target, `cargo test --locked --workspace` (3), `cargo build --locked --offline --release --target wasm32-unknown-unknown`. Checked parity, malformed inputs and fallback in the API suite. No Rust production switch.
- PASS local Docker API build with BuildKit and ephemeral CA mount described in operations. The first build lacked the network CA. A second exhausted local VFS space. Combining install, generation and build and reducing copy layers resolved it. Image `sha256:bfa3918cf1f3fb1cb43a3942c9b79bfedeedc1cf750464ee635ff15b9c13034a`. No production boot or restore claim.
- Single-agent functional review caught double counting competing plans and a ranking example in which the fair plan already won. Sum only the best open estimate per template and sweep monitor times. Security review covered class scope, projection, replay, overlapping groups, stale approval and role changes. Test fixtures reject forged time totals, wrong members, duplicate recipients, stale digest and missing labor attestation. No independent audit.
- NOT RUN real school data, guardian verification, paid model quality, external MSH/MC, 1×1/2×2/2×4 profiles, long-term leak testing, production restore, screen reader users and UAT. Prior [production gates](../reviews/PR25_RELEASE_GATES.md) remain open.
