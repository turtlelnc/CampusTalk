# Version queue

Status values are TODO, IN_PROGRESS, REVIEW, BLOCKED and DONE. A dash denotes no evidence yet. See TEST_RESULTS for runs and CURRENT_STATE for the latest checkpoint.

| ID | Version | Priority | Depends on | Scope and acceptance | Status | Evidence | Commit | PR |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S1 | 0.5.1 | P1 | main | Class role, assignment, trial, transition guards and atomic events | DONE | Class access, transitions and duplicate creation | fbf54d7 | #23 |
| S2 | 0.5.1 | P1 | S1 | One settlement and decision per contribution, complete totals | DONE | Concurrent settlement, reversal, 205 entries | 90fe181 | #23 |
| S3 | 0.5.1 | P2 | main | Bounded recovery, SSE and contract coverage | DONE | 53 interruptions once, API 108, web 13 | 429ef96, 44aa9dc | #23 |
| U1 | 0.6.0 | P2 | S1–3 | Domain boundaries, navigation, theme, keyboard, mobile and language checks | DONE | 109 API, 15 web, 25 mock, 3 live, 24 layout checks | 81a5867 | #24 |
| L1 | 0.7.0 | P1 | U1 | Scoped family links, publication preview, idempotent delivery and source revisions | REVIEW | Learning API and live browser scenarios | 92f00c1, 610efbb, 708678f | #25 |
| L2 | 0.7.0 | P1 | L1 | Independent retry, reflection, transfer, spaced review and editable AI review draft | REVIEW | Learning API and live browser scenarios | 92f00c1, 610efbb, 708678f | #25 |
| G1 | 0.7.0 | P1 | U1 | Rule history, conflicts, human review, activation and rollback | REVIEW | Governance API, simulator and trial browser flows | 92f00c1, 610efbb, 708678f | #25 |
| G2 | 0.7.0 | P2 | G1 | Deterministic class simulation and comparison scenarios | REVIEW | Simulator API and browser, synthetic comparisons | 92f00c1, 610efbb, 708678f | #25 |
| R1 | 0.7.0 | P2 | G2 | Measured engine, parity, failure isolation, TypeScript fallback | REVIEW | Rust toolchain checks, Wasm parity, fallback and timeout tests | 92f00c1, 610efbb, 708678f | #25 |
| O1 | 0.7.0 | P1 | R1 | Resource limits, recovery, readiness, shutdown and restore drills | REVIEW | API and SSE samples on 8 GiB, isolated restore passed, constrained memory profiles pending | 92f00c1, e1006cd | #25 |
