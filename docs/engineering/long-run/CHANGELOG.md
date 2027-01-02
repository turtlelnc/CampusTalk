# Version record

The starting release v0.5.0 points at 08792b5a7e1481089597419ea235d1a3f8ba12059e83aaadab3e6082cd846f21. Development begins at main 2eebf6e, including #21 and #22. See [original notes](../../aiy/RELEASE_v0.5.0.md).

## v0.5.1 · build 27010103

Based on main 2eebf6e. Class writes now serialize role changes, duty actions, trial creation and ledger decisions. Client request ids protect retries. Reversals are linked entries, balances use the whole ledger and student history is scoped. Recovery uses bounded pages, verifies uncertain external writes manually and ends blocked SSE connections. Class PATCH no longer resets an omitted timezone. Generated OpenAPI includes the existing Relay reads and edits. Statement of limits in [security](../../../SECURITY.md).

Upgrade with pnpm install --frozen-lockfile, pnpm generate, pnpm contract and pnpm build. Verify applied migrations with Prisma before starting one instance. No new migration, infrastructure or provider required. Drain writes before reverting both application builds to 2eebf6e. Preserve the live database and audit history. Do not run older class mutations against newer balances or disputed entries. Disable writes during rollback and reconcile outstanding external publications manually.

## v0.6.0 · build 27010201

Split Relay domain modules, bounded document listing, unified navigation and accessible forms. Teachers can manage a class and review evidence without AI. Trial inputs, handover details and reversal checks now run in CI with fictional browser users.

No new migration. Install with the frozen lockfile, generate the client, verify existing migrations, build and deploy both applications. If necessary drain writes, deploy v0.5.1 (c7cb274) and retain the database. The older UI ignores the optional verification note. Keep audit rows and assess pending upstream requests before restarting workers. Remaining limits include full search-page traversal and lack of real classroom feedback.

## v0.7.0 · build 27010203 · draft PR #25

The continuation completes the learning preview and publication UI, verified family linking, role dashboards, student review and the class simulator entry point. It adds multi-class unread delivery, current-account checks for student review tools, live browser test coverage, linked screenshots and Rust CI checks. See the [release notes](../../aiy/RELEASE_v0.7.0.md) and [verification log](TEST_RESULTS.md).

## 0.8.0 · build 27010204

[CampusEconomy](../../aiy/RELEASE_v0.8.0.md) adds class-scoped activity cost evidence, comparison, sign-off, manual review and study export. The release note covers the additive migration, compatibility and rollback. Candidate, pending review.
