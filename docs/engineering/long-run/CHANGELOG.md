# Version record

The starting release v0.5.0 points at 08792b5a7e1481089597419ea235d1a3f8ba12059e83aaadab3e6082cd846f21. Development begins at main 2eebf6e, including #21 and #22. See [original notes](../../aiy/RELEASE_v0.5.0.md).

## v0.5.1 · build 27010103

Based on main 2eebf6e. Class writes now serialize role changes, duty actions, trial creation and ledger decisions. Client request ids protect retries. Reversals are linked entries, balances use the whole ledger and student history is scoped. Recovery uses bounded pages, verifies uncertain external writes manually and ends blocked SSE connections. Class PATCH no longer resets an omitted timezone. Generated OpenAPI includes the existing Relay reads and edits. Statement of limits in [security](../../../SECURITY.md).

Upgrade with pnpm install --frozen-lockfile, pnpm generate, pnpm contract and pnpm build. Verify applied migrations with Prisma before starting one instance. No new migration, infrastructure or provider required. Drain writes before reverting both application builds to 2eebf6e. Preserve the live database and audit history. Do not run older class mutations against newer balances or disputed entries. Disable writes during rollback and reconcile outstanding external publications manually.
