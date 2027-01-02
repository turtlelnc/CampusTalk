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
