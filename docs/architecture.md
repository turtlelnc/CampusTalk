# Architecture

[Development](development.md) · [API guide](api.md) · [Security](../SECURITY.md)

CampusTalk runs a React client and one Express application. The client
presents evidence and decisions. The server owns authentication, school
membership, model calls, task state and approval checks.

```mermaid
flowchart LR
    Web[React workspace] -->|REST and SSE| API[Express API]
    API --> DB[(MySQL)]
    API --> Tasks[Task runtime]
    Tasks --> Model[Selected model provider]
    Tasks --> Tools[Registered tools]
    Tools --> Spaces[Information spaces]
    Spaces --> DB
    Tools -->|Scoped queries| School[MSH and MC]
    API -->|User decision| Approval[Approval checks]
    Approval -->|Publish or grade| MSH[MES-Homework]
```

## Where to make a change

| Concern | Start here | Verify against |
| --- | --- | --- |
| Session and school access | [API routes](../apps/api/src/http), [membership](../apps/api/src/school.ts) | [School UI](../apps/web/src/School.tsx), [API tests](../apps/api/tests/gateway.test.ts) |
| Message and event handling | [Task runtime](../apps/api/src/runtime.ts), [event stream](../apps/api/src/events.ts) | [Browser API](../apps/web/src/api.ts), [task UI](../apps/web/src/Task.tsx) |
| Model capabilities and tools | [Providers](../apps/api/src/provider.ts), [tool registry](../apps/api/src/tools.ts) | [Model settings](../apps/web/src/Providers.tsx), [contract tests](../apps/api/tests/contracts.test.ts) |
| Records and evidence | [Space rules](../apps/api/src/space.ts), [transactions](../apps/api/src/intelligence.ts) | [Views](../apps/web/src/Views.tsx), [browser tests](../apps/web/e2e) |
| School actions | [Adapters](../apps/api/src/campus.ts), [approval](../apps/api/src/approval.ts), [grading](../apps/api/src/grading.ts) | [Workbenches](../apps/api/src/workbench.ts), [identity bridge](../apps/api/src/managed/bridge.ts) |

## From a message to a decision

1. The server validates the session, model selection and file ownership.
   A transaction records the message and task. A repeated message ID with the
   same payload in the same scope resolves to the original task.
2. The runtime sends selected context to the configured model. A proposed
   tool call must match a registered tool and the user's permissions.
   Business queries also require a verified upstream mapping.
3. The browser follows task events over Server-Sent Events (SSE). The
   [content filter](../apps/api/src/public-content.ts) also applies to replay.
   Render structured results with local components. Treat text as data.
4. Publishing or submitting work for grading requires a user decision bound
   to a specific operation. Before writing, the server rechecks the source.
   If the result is uncertain, check MSH before any further action.

## Storage and recovery

The [Prisma schema](../apps/api/prisma/schema.prisma) stores account and
identity records separately from user-owned documents. Each space contains
schemas, records and views. A revision check protects against stale edits.
A task or space ID and sequence number identify each stored event.

Run a single API instance. Active cancellation and rate limits depend on
process-local state. A restart marks queued, running or cancelling tasks as
interrupted. It does not replay uncertain writes. Large spaces are read as
whole documents, and some lists are paginated in memory. Plan shared leases,
rate limiting and data access changes before scaling out.

## Contract changes

Update [Zod definitions](../packages/contracts/src/index.ts) and
[the generator](../apps/api/src/contract.ts) alongside the routes. Regenerate
[OpenAPI](../packages/contracts/openapi.yaml) with `pnpm contract`. Update
[client validation](../apps/web/src/protocol.ts), the [mock](../apps/web/mock/server.ts)
and tests together. The [original proposal](https://github.com/turtlelnc/CampusTalk/blob/2341e42799fda50338bb1143ec4701675e49299c47bc538a26b6496802418a71/API-Documentation.md)
is preserved in Git history for design context.

## Personal intelligence

[CampusTraceHarness](../apps/api/src/agent.ts) builds a per-task tool list from the
role and mapped systems, checks arguments against the registry and limits the
model to 16 calls. It retries a transient generation failure once. Tools run in
the Express process. Model text never grants permissions or triggers an
external write. The runtime stores steps and artifacts before the next turn.
The provider must support streaming Chat Completions and native tool calls for
these workflows. Text-only configurations are for conversation.
Before each shared model request, including retries, the provider checks the
member's current school, role and active status against the original grant
and model revisions. A request already sent may finish after revocation.

[Memory tools](../apps/api/src/memory.ts) read owner-scoped documents.
The model can request a revision, which stays beside the current value until
the user decides. Undo restores the prior proposal and evidence while advancing
the revision. User-entered grades are checked against the named student's
excerpt and metric. This is a conservative Chinese text heuristic. Ambiguous
input should be checked against the original message.

MSH class statistics are handled separately. Each successful statistics call
registers a random reference for the run. Import rechecks the mapping, binds
the field path and upstream revision, and deduplicates by owner, school, class,
subject and assignment. When a space is selected, the import transaction
requires an existing match for that exact space. A changed snapshot of the same assignment conflicts.
A new assignment appends rows. Source correct rates are fractions from 0 to 1.
The server subtracts the two confirmed rates in the requested order. Users
should check the assignment order, topic and sample size. A class rate does
not establish individual mastery. Commentary and plans remain distinct from
calculated facts. Changing an input invalidates dependent recommendations.

All additions use existing Document, TaskEvent and Audit storage. No SQL
migration is required. See the [validation notes](personal-intelligence.md).

## CampusTrace Harness / 校迹明鉴

The single agent derives tool availability from current school grants, personal
history consent and existing role permissions. It applies a per-task call budget.
Versioned Prisma documents hold per-user, per-school preferences, school policy
and owner-bound pending proposals. Confirmation rechecks membership, grants
and policy revision inside the write transaction. No new database tables are needed.
See [configuration and limits](campustrace.md).

## CampusRelay / 交棒

V0.5.0 adds shared class tables (`ClassRoom`, `ClassMember`, `RelayTask`, `RelayEvent`, `WorkflowRule`, `ImprovementProposal`, `TrialRun`, `PointLedger`, `PointAppeal`, `CounterExample`) through migration `20270101192550_relay_v05`. Personal `Document` spaces stay owner-scoped and separate.

- Domain service: [relay/service.ts](../apps/api/src/relay/service.ts) exposes the same domain functions to REST and the restricted tool registry. [Access](../apps/api/src/relay/access.ts) holds the class lock and checks membership. [Classes](../apps/api/src/relay/classes.ts), [duties](../apps/api/src/relay/duties.ts), [proposals](../apps/api/src/relay/proposals.ts), [trials](../apps/api/src/relay/trials.ts), [rule storage](../apps/api/src/relay/rule-store.ts) and the [ledger](../apps/api/src/relay/ledger.ts) use those shared guards for membership checks (same-school boundary, active/unexpired term, same-school `SCHOOL_ADMIN` treated as homeroom even without a member row), the task state machine (`draft → assigned → running → needs_verification → completed`, with `needs_evidence` resubmittable by the assignee and `cancelled`), the proposal state machine (`proposed → pending_approval → trial → pending_settlement → adopted`, plus `rejected`, `paused`, `superseded`), trial guards (members must be active class members, proposer excluded and consecutive groups compared by `User.id`), draft rules that never supersede the active version, points settlement with typed references and appeal reversal, and counterexample access control (public samples versus class records).
- Rule engine: [relay/rule.ts](../apps/api/src/relay/rule.ts) validates finite operations and returns a three-state verdict (pass / fail / needs_evidence); [relay/cases.ts](../apps/api/src/relay/cases.ts) generates the 181 scenarios from parameters rather than hard-coded answers; [relay/optimize.ts](../apps/api/src/relay/optimize.ts) finds indistinguishable normal/abnormal pairs, suggests the cheapest next check and evaluates edit candidates. All pure functions run without model keys.
- Net benefit: [relay/benefit.ts](../apps/api/src/relay/benefit.ts) de-duplicates overlapping intervals per person inside each trial, sums parallel participants, then sums across trials (reused placeholder names or zero start times in different rounds never merge), and reports `needs_evidence` instead of treating missing time as zero.
- Ledger summaries: [relay/points.ts](../apps/api/src/relay/points.ts) counts `approved` and `reversed` entries as cancelling pairs, so an original +2 and its appended −2 reversal net to zero; pending and rejected entries never count.
- HTTP routes: [http/relay.ts](../apps/api/src/http/relay.ts) under `/api/v1`; the web UI lives in [Relay.tsx](../apps/web/src/Relay.tsx) and calls the same `/relay/verify` and `/relay/demo` endpoints as the tests.
- Agent tools `list_classes`, `list_class_tasks`, `get_class_task`, `run_rule_verification` and `propose_relay_improvement` are read/draft only; a proposal never changes the active rule. `create_lesson_plan` shares one schema between its declared tool definition and its runtime parser (`duration` is required, 5–120 minutes).
- Security matrix and review-fix record: [docs/aiy/SECURITY.md](aiy/SECURITY.md) and [docs/aiy/STATUS.md](aiy/STATUS.md).

## Learning publications and class simulation

The learning domain uses the shared session and class membership checks. A publication stores one versioned event and one recipient record per selected student. The class transaction commits the preview-bound publication, delivery records and audit entry together. A correction records both versions and supersedes the former event. The teacher, student and parent views construct their fields from role-specific allowlists. The parent resolves a still-active family link and the child's current class membership for every feed, question and read receipt.

CampusTwin uses the same governance rules and deterministic case verifier as CampusRelay. It reads an authorized baseline and runs on a fictional, bounded assignment plan. Publishing rules still requires the teacher workflow. The independent counterexample ranking worker can run TypeScript or the pinned Rust/Wasm module with bounded execution and TypeScript fallback. See [Rust execution](rust.md) and [the version notes](aiy/RELEASE_v0.7.0.md).

## Organizational evidence

```mermaid
flowchart LR
  Relay[Class membership and trial evidence] --> Gate[assertProposalEligible]
  Twin[Rule version and counterexamples] --> Gate
  Gate -->|observation checks| Cost[Activity intervals and fairness]
  Cost --> Proof[Versioned EconomyRecord]
  Proof -->|signed digest| Gate
  Gate -->|decision checks| Approval[Teacher adoption and point review]
  Approval --> Ledger[Ledger and appeals]
  Proof --> Read[Scoped projection]
  Read --> Teacher[Efficiency tab]
  Read --> Trace[CampusTrace read tools]
```

The same class lock serializes trial, evidence and ledger mutations. Observations depend on the proposal rule and ordered trial revisions. The server hashes the candidate, saved comparison and inputs, then appends a new snapshot per change. A run node is reused only for identical normalized input on the same side and trial ID. Aggregates are rebuilt from those nodes. Confirmation binds the latest digest. Approval rechecks membership, disjoint groups, evidence, active rule provenance and eligibility. Superseded evidence cannot approve a pending credit. Submit settlement again to rebind a pending entry under audit. Previously posted points require manual appeal and an independent decision.

Class evidence uses existing Relay identifiers, Audit, Document request fingerprints and CampusTrace tool scopes. MSH EvidenceRegistry is scoped to assignment readings and must not mint classroom work receipts. Rule simulation continues to use the bounded case suite. Economy uses TypeScript. The optional Rust/Wasm worker remains limited to counterexample pair ranking.
