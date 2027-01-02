Competition Candidate — Pending Maintainer Review

This release is intended for controlled competition evaluation.
It is not approved for production deployment in real schools.
The associated pull request remains subject to maintainer review.

# CampusTalk V0.8.0 — CampusEconomy

Build **27010204**. Base `0e1274c34db1df8dd502616be07433e2926c3de432170f1b808f36c766d829c8` (#26). Tested code and scripts `7215388938b563b63a34a44ac3e6fbc2ece1b2925b62e2771fda9a7244f4cb60`. The PR head additionally includes delivery records. These are proposed release notes, not a publication record.

## What changed

Teachers can compare person-time with elapsed time, see cost transfers even when the total falls, prioritize class workflows, verify independent trials, and correct observations without deleting the original evidence. The Efficiency tab shares the rule suite and ledger with Relay. Four teacher-only read tools expose scoped summaries. Calculations, simulation and approval work without a model key. Study JSON is separate from settlement. No MC writes or external model calls are needed. See the [Chinese walkthrough, rubric and experiment](CAMPUS_ECONOMY.md).

## Upgrade and rollback

1. Back up MySQL and validate restore on an isolated copy. Stop writers. Keep the existing four migrations and apply `202701021315_economy` using `pnpm install --frozen-lockfile`, `pnpm generate` and `pnpm migrate`. It adds EconomyRecord, foreign keys, lookup indexes and a unique classroom/stream/revision key. No old rows are overwritten or automatically certified.
2. Rebuild the web client and API with `pnpm build`. Run one API instance. Check health, readiness, staff access, two sample trials and denied student access before controlled testing. Keep TS as the default. Install the locked Wasm artifact only when testing parity. Use the [operations guide](../operations.md).
3. Existing trials need fresh verification. Pending improvement entries need an adopted proposal and matching signed evidence. Affected historical credits require human review. Do not infer payment entitlement from a past approval. Confirm all labor intervals, including setup, before signing. Rebind a stale pending item with an identical settlement request after re-verification.
4. For rollback, freeze approval and settlement writes first. Restore the verified #26 API and web together, retain the additive table and audit history, and reconcile pending decisions manually. Older clients do not enforce the new evidence conditions. Do not reopen those writes until a compatible build is available. Use a tested backup for disaster recovery only after assessing intervening writes.

## Verification and limits

See the [test record](../engineering/long-run/TEST_RESULTS.md) and [measurements](../engineering/long-run/BENCHMARKS.md). Local MySQL, Chromium, Docker image build and Rust/Wasm tests use synthetic inputs. The shared dashboard samples recent tasks and proposals. Its rolling summaries are not a financial statement. Cost categories, time corrections and physical conditions are teacher attestations. An estimate is never accepted as a settlement record. Role changes, member departures and rule revisions can invalidate eligibility. An approved credit stays posted until a separate appeal decision.

Production **NO-GO**. Pending maintainer review, independent security and privacy review, school authorization, guardian verification, real MSH/MC and approved model tests, assisted access testing, stakeholder UAT, low-memory profiles, sustained load and production disaster recovery. No real economic impact, regulatory approval or competition score has been established.

The [repository policy](../development.md#releases) reserves Latest for regular releases and uses RC suffixes and prereleases for candidates. No v0.8.0 tag should be created from this unreviewed candidate. After regular release approval, revalidate the exact reviewed SHA, update the notes to reflect that decision, and check the tag remains unused.
