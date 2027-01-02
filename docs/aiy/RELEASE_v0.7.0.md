# CampusTalk 0.7.0 · build 27010203

This document tracks the release candidate on `feat/campustalk-v0.7.0`. Deployment and test results apply to the revisions recorded in the [verification log](../engineering/long-run/TEST_RESULTS.md).

## Product changes

- **CampusOnce and CampusProof.** Teachers enter a question manually or choose a question from an authorized MSH assignment, select students, and review the teacher, student and family views before publishing. Each publication has a source revision, per-student delivery records and an audit event. Corrections supersede the old publication and open a fresh learning activity for the recipients of the correction. Teachers can inspect evidence on the original delivery.
- **CampusLoop.** Students can retry, request teacher-written hints, explain the mistake, practice a different question and schedule a later check. A teacher-confirmed decimal can be checked automatically. Other submissions wait for a teacher. The AI review action opens an editable conversation draft. AI output does not update learning verification.
- **CampusBoundary.** The school owner administrator (`School.adminId`, the only role allowed to provision accounts) can provision a parent or student account. A teacher verifies the guardian and identified recipient through the school's process, then issues an expiring one-time code tied to that account and child. Parents can select a linked child's record, read notices, and ask about scoped progress. Parents and teachers can revoke a link; deactivation or expiry of a student's class membership revokes old links and re-enrolment requires a new invitation.
- **CampusTwin.** The class simulator compares a structured candidate rule with a versioned baseline on fictional duties and staff. It exposes workload, time, counterexamples and the evidence needed for trial. Existing class duties, points, proposal review and independent trials remain integrated in CampusRelay. Authorized teachers can inspect versions and restore an earlier safe rule as a new version.
- **Rust and operations.** A worker can run the portable Rust/Wasm counterexample ranker, compare it in shadow mode, or use the TypeScript engine. The API probes MySQL, drains work during shutdown, and preserves uncertain write markers through restart.

## Upgrade and rollback

1. Back up the database and secure its separate encryption key. Stop the existing API instance before switching versions.
2. Use Node 24 and pnpm 10.34.10. Install from the frozen lockfile, generate Prisma, and build. Run `pnpm migrate` to add `FamilyLink`, `LearningEvent` and `LearningRecipient`. Existing tables and rows are retained by the migration.
3. Start the new API and serve the matching web build. Check `/api/v1/health` with a loopback request. The API still uses `/api/v1`. Existing clients can continue using their previous routes.
4. To disable Wasm, set `RELAY_COMPUTE=ts` and restart. To roll back the application, redeploy the verified v0.6.0 API and matching web build. Retain and protect the additive tables. The older UI does not serve the parent and learning workflows. If returning database contents to an earlier point is necessary, rehearse that restore into a new database before switching connections.

## Verification pending before release

Real school accounts, paid provider requests and production MSH/MC integration require separate authorization and evidence. The MSH import is limited to assignment question metadata. The teacher selects recipients and enters answers and feedback. There is no verified upstream student-level wrong-answer feed. The browser fixtures use synthetic accounts and manually sourced questions. Parent questions summarize the latest 12 scoped records. Rule validation cases cover the equipment and homework templates. Templates without dedicated cases can illustrate staffing, workload and timing. See the [capacity procedure](../capacity.md) for benchmark scope and [innovation evidence](INNOVATION_EVIDENCE.md) for the reproducible workflows.
