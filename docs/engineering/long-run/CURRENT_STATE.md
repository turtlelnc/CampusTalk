# Recovery checkpoint

- Version 0.5.1 on release/v0.5.1. Inspected HEAD before this checkpoint commit 44aa9dc601b3aa4f4987b300a115e3c582e48ccd2ba236d9188c5fa5cf2e2d6f. Resolve the live HEAD with `git rev-parse HEAD`.
- Completed S1, S2 and S3. Latest application commit is the inspected HEAD above. Only documentation, checkpoint and fictional screenshot pending at this checkpoint.
- PASS local 108 API, 13 web and 22 mock Chromium tests, build, typecheck, lint with warnings, contract, isolated migration and audit. Local upstream MSH/MC smoke PASS. No known failing test. Unverified live provider and school research listed in BLOCKERS.
- Preparing the PR to main 2eebf6e. Latest published tag when written is v0.5.0 on 08792b5. Review PR and CI, publish from the verified merge, then start U1 from that revision.
- Local requirements include Linux, Node 24, pnpm 10.34.10, MySQL 8.4 on loopback campustalk_test, and Chromium. See [verification](TEST_RESULTS.md), [queue](TASK_QUEUE.md) and [dependencies](BLOCKERS.md).
- Resume by reading AGENTS.md and all files here. Check git status -sb, git rev-parse HEAD, fetch origin and tags, check PR heads, merges, releases and CI. Confirm the test URL before pnpm generate and pnpm migrate. Repeat the last affected test and compare the current SHA with the checkpoint before continuing.
