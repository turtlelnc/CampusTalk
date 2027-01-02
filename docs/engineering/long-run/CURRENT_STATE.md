# Recovery checkpoint

- Version 0.6.0 on release/v0.6.0. Inspected HEAD before this checkpoint commit 86e3dc93fb982dcc25f4b9401b466e8e60424acb6c1f8052c38346285c1c3499. Resolve live HEAD with `git rev-parse HEAD`.
- U1 in review on the published v0.5.1 base. All local gates passed. No open PR at capture, release pending. 109 API, 15 web, 25 Mock E2E, 3 local integration E2E and local upstream smoke passed. No remaining known test failure.
- Pending documentation and screenshot checkpoint. Next push, verify the PR and main, then start G1 from the verified revision. Real school and paid model work excluded.
- Local requirements include Linux, Node 24, pnpm 10.34.10, MySQL 8.4 on loopback campustalk_test, and Chromium. See [verification](TEST_RESULTS.md), [queue](TASK_QUEUE.md) and [dependencies](BLOCKERS.md).
- Resume by reading AGENTS.md and all files here. Check git status -sb, git rev-parse HEAD, fetch origin and tags, check PR heads, merges, releases and CI. Confirm the test URL before pnpm generate and pnpm migrate. Repeat the last affected test and compare the current SHA with the checkpoint before continuing.
