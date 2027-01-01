# Verification log

PASS, FAIL, SKIPPED, BLOCKED and NOT RUN refer to a named revision and command. Baseline main CI [53198392029](https://github.com/turtlelnc/CampusTalk/actions/runs/53198392029) PASS. Local frozen install, generate, migrate and contract PASS, no generated diff. New code pending test.

### S1

Baseline pnpm test passed 96 API and 13 web cases. pnpm build passed. Three new access / workflow tests failed on the original implementation and the duplicate create test returned two distinct ids. With class transactions and request ids, pnpm contract, pnpm typecheck and pnpm test passed (100 API, 13 web). The database was loopback MySQL 8.4.13 using campustalk_test and fictional accounts. Model responses were fixtures.

### S2

Two concurrent settlements originally returned a 409 and the same 205-point fixture showed only 200 points. After locking, full-history aggregation and append-only disputes, 52 focused checks and typecheck passed. Removing global test-table deletes exposed an assertion assuming exactly one public sample. The fixture now asserts the new sample is present and **every** external result is public even with pre-existing samples. The repeated route suite passed alongside the deliberately failing recovery regression in S3.

### S3 recovery

Concurrent startup originally failed with CONFLICT in save during the second scan. After keyset paging, locking and status recheck, two scans across 53 tasks yielded exactly 53 interruption events and no external writes. pnpm test passed 103 API and 13 web checks. pnpm typecheck passed. Additional transport and contract checks follow.
