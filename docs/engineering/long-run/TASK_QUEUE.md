# Version queue

Status values are TODO, IN_PROGRESS, REVIEW, BLOCKED and DONE. A dash denotes no evidence yet. See TEST_RESULTS for runs and CURRENT_STATE for the latest checkpoint.

| ID | Version | Priority | Depends on | Scope and acceptance | Status | Evidence | Commit | PR |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S1 | 0.5.1 | P1 | main | Class role, assignment, trial, transition guards and atomic events | DONE | Class access, transitions and duplicate creation | fbf54d7 | #23 |
| S2 | 0.5.1 | P1 | S1 | One settlement and decision per contribution, complete totals | DONE | Concurrent settlement, reversal, 205 entries | 90fe181 | #23 |
| S3 | 0.5.1 | P2 | main | Bounded recovery, SSE and contract coverage | DONE | 53 interruptions once, API 108, web 13 | 429ef96, 44aa9dc | #23 |
| U1 | 0.6.0 | P2 | S1–3 | Domain boundaries, navigation, theme, keyboard, mobile and language checks | REVIEW | 109 API, 15 web, 25 mock, 3 live, 24 layout checks | eb4c189, 8212547, 972f685, 86e3dc9 | pending |
| G1 | 0.7.0 | P1 | U1 | Rule history, conflicts, human review, activation and rollback | TODO | — | — | — |
| G2 | 0.7.0 | P2 | G1 | Reproducible class simulation and collaboration experiments | TODO | — | — | — |
| R1 | 0.8.0 | P2 | G2 | Measured engine, parity, failure isolation, TS fallback | TODO | — | — | — |
| O1 | 0.9.0 | P1 | R1 | Resource limits, recovery, readiness, shutdown and restore drills | TODO | — | — | — |
