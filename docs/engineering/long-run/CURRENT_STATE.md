# Recovery checkpoint

- Version 0.5.1 in progress on release/v0.5.1. Inspected HEAD 2eebf6e8313ffc4d42f8012fd771ab677e234463d5821e858451af4ec40141f1 (main, CI 53198392029 passed).
- Latest release v0.5.0 points at 08792b5 before the fixes in merged #21. #22 synchronized documentation. No open PR at baseline.
- Completed repository, contract and class service inspection. Running local baseline. Next fix S1, then S2. Only the recovery records are pending at this checkpoint.
- Node 24, pnpm 10.34.10, MySQL 8.4 loopback campustalk_test, Chromium. See [test log](TEST_RESULTS.md) and [issues](BLOCKERS.md).
- On resume read AGENTS.md and all files here, run git status -sb and git rev-parse HEAD, fetch origin and tags, check PR heads, merges, releases and workflow runs. Confirm test URL before pnpm generate and pnpm migrate. Recheck the last affected suite. Compare the current SHA with the recorded checkpoint before continuing.
