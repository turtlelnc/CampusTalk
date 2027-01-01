# CampusTalk engineering roadmap

Each row starts on the latest verified main or an explicitly listed dependency branch. Run frozen install, generate, isolated migration, contract drift check, lint, typecheck, test, build, E2E and high-severity audit. Review the diff for functionality, then separately for access, concurrency, failure and data safety. Record local evidence and CI separately. Publish only from verified merged revisions. Never retarget old tags.

| Version | Outcome | Release gate |
| --- | --- | --- |
| 0.5.1 | Trustworthy class actions, settlement and task recovery | Race and authorization regression suite, no unresolved critical finding |
| 0.6.0 | Modular TypeScript, consistent navigation and forms | Browser matrix, API compatibility and resource comparison |
| 0.7.0 | Reviewed rule lifecycle, deterministic comparison, evidence and retrospective | Three reproducible technical comparisons plus UI and API tests |
| 0.8.0 | Optional Rust computation | TypeScript parity including failures, reproducible build and fallback |
| 0.9.0 | Reliable single-instance operations | Recovery drills, soak results, deployment and restore instructions, verified limits |

Use fictional data. Paid services, school research, destructive migrations and protected merges require the relevant permissions. Record each external blocker in [BLOCKERS](BLOCKERS.md).
