# Recovery checkpoint

- Version 0.6.0 on release/v0.6.0. Inspected HEAD before this checkpoint commit c7cb274d011adf556086134669e1c52186736a9cf9c0249114de1268d18023db. Resolve live HEAD with `git rev-parse HEAD`.
- PR #23 merged, v0.5.1 published and verified on c7cb274. No active PR at this checkpoint. Base branch checks passed. 108 API, 13 web, 22 mock browser tests.
- U1 in progress. Task list loads all rows before slicing. 15 mock Chromium states inspected at desktop and 375px. Six low contrast elements on mobile dark home and tasks, including 1.16 to 1 fields. Next split high-risk Relay responsibilities, page queries and retest before UI changes. No failing build. Only recovery and benchmark records pending.
- Local requirements include Linux, Node 24, pnpm 10.34.10, MySQL 8.4 on loopback campustalk_test, and Chromium. See [verification](TEST_RESULTS.md), [queue](TASK_QUEUE.md) and [dependencies](BLOCKERS.md).
- Resume by reading AGENTS.md and all files here. Check git status -sb, git rev-parse HEAD, fetch origin and tags, check PR heads, merges, releases and CI. Confirm the test URL before pnpm generate and pnpm migrate. Repeat the last affected test and compare the current SHA with the checkpoint before continuing.
