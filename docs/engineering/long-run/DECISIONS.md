# Decisions and review log

## Baseline inspection, main 2eebf6e

Same-agent functional pass and separate authorization / reliability pass. Findings below are source observations requiring regression evidence. Earlier #21 fixes are already on main.

| Severity | Observation and evidence | Work |
| --- | --- | --- |
| P0 | None confirmed in this inspection | Reassess before release |
| P1 | relay/service.ts membership trusts the class role in isolation. listTasks and taskView only check class access even though student duties are assignment scoped. Task creation and events use separate commits. | S1 |
| P1 | proposalTransition only guards three targets. completeTrial lacks participant and proposal-state guards. createTrial counts versions outside a transaction. | S1 |
| P1 | reviewPoints and decideAppeal read a status before unguarded writes. appealPoints upserts over a previous decision. pointsSummary totals only the last 200 records. | S2 |
| P2 | recover fetches every interrupted task including its body at once. SSE backpressure waits without a deadline. OpenAPI omits Relay reads and PATCH handlers. | S3 |
| P3 | Relay.tsx formats due dates by slicing UTC text and provides a no-op retry for demo data. | U1 |

Keep one Express process, use existing MySQL transaction primitives and preserve pre-existing rows. A current application rollback targets the last verified main, not the early v0.5.0 binary.

### S1 and S2 review

Functional pass checked role changes, task lifecycle, proposal/trial order and per-recipient keys. Reliability pass checked stale memberships, cross-class ids, collation variants, double posting, claimant isolation and reversal pairs. Lock a single class before any consistent read. No external call in that transaction. Preserve MySQL collation for logical contribution lookups, using a digest only when the old stored key would overflow. This bounds the lock scope but can serialize busy classes. No migration or financial data rewrite.

### S3 runtime

Functional pass verified sequence resume, awaiting approval, cancellation and expiry. Reliability pass reproduced simultaneous recovery, bounded backlog pages and socket stalls, and checked against replaying a write. Close an unresponsive SSE reader after 10 seconds of blocked writes. Invalid cursors are rejected before opening the stream. Completed sessions and new messages serialize on their parent. Recovery is a startup step for a **single** instance. No live-instance failover or distributed ownership is assumed.

### S3 contracts and rules

Same-agent functional review found missing reads/PATCH entries and a reset to Shanghai on a partial class edit. Scope-dependent query parameters and the array response shape are now generated and tested against the router. The rule demo and local mock call the same offline verifier. Approval rechecks the submitted target set, including identifiers that coincide with the default external item. Security review added iterative size/depth validation before recursive parsing at both user and tool boundaries. Trial/rotation ids must be canonical even under a case-insensitive MySQL collation. Public sample lists mask other authors' identifiers. Avoid sharing any private data through public samples.

## v0.6.0

Functional pass by the implementing agent. Keep the Relay service facade, share checks and transactions, map actual handover fields and require explicit trial data. Preserve dependencies when removing a redundant step. The previous default example accepted 12 incorrect deposits. Require physical checks and surface real reviewer feedback. Lazy-load the workspaces while retaining focus in the mounted shell.

Separate safety pass by the same agent. Validate cursor owner, kind, parent and canonical ID. The page query skips tombstones without unbounded result materialization. Preserve pending request IDs on unchanged retries. Scope appeal drafts by row and class. Verify revocation after switching between fictional classes. The browser fixture binds to loopback and rejects production and other database names. Use only disposable test data. No independent auditor participated.

## v0.7.0 continuation

The functional pass traced the teacher's preview, publication and proposal through their shared contracts and persistence. It exercised failed browser selectors, adding a second class and changing locale. A student with several memberships now gets class-scoped unread counters, defaults to a class with unseen feedback and keeps their selection after reading it.

The same agent separately reviewed authorization and recovery. The student AI tool rechecks the current active account and role inside the class read transaction because the runtime can still hold the earlier user snapshot. A regression test disables the account and uses that original snapshot to check the action is denied. The existing family tests cover token audience, expiry, one-time use, revocation, cross-school isolation, role allowlists, revision conflict and read receipts. Human verification still determines guardianship and open-ended answers. No independent third-party security assessment was performed.
