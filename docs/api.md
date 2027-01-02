# CampusTalk API

[OpenAPI 3.1](../packages/contracts/openapi.yaml) · [Zod schemas](../packages/contracts/src/index.ts) · [Operations](operations.md)

All paths below are relative to `/api/v1`. Run `pnpm contract` from the root
to regenerate the specification. The [API routes](../apps/api/src/app.ts)
and [web client](../apps/web/src/api.ts) share these conventions.

## Requests and responses

- `GET /health` queries the database. `POST /auth/register` and
  `POST /auth/login` establish an HttpOnly session. Send credentials on
  subsequent requests. `GET /auth/me` returns the current identity.
- Every write, including login, needs an `Origin` matching `FRONTEND_ORIGIN`
  and either `X-CampusTalk: 1` or `X-Requested-With: CampusTalk`.
- JSON responses include `ok`, `request_id` and its alias `requestId`.
  Success includes `data`. Failure includes `error.code`, `error.message`
  and `error.retryable`. Binary downloads and event streams use their own
  content types.
- Paginated reads return `items` and `next_cursor`. Pass that cursor back
  until it is null. `limit` defaults to 50 and accepts 1–100.
  `GET /model-providers` returns an unpaginated `items` array.

## Follow a task

Choose a configured `id` from `GET /models`. Send `POST /tasks` for a new
conversation or `POST /sessions/{id}/messages` to continue one. Replace the
sample model ID and issue a new client message ID for each new message.

```json
{
  "client_message_id": "math-review-01",
  "model_id": "example-model",
  "content": "帮我制定一份二次函数复习计划。",
  "attachments": []
}
```

1. HTTP 202 returns a task ID. Use `GET /tasks/{id}` to retrieve `session_id`,
   `runtime_status` and `last_seq`. Resending the identical message with the
   same ID in the same scope yields the original task. A changed body conflicts.
2. Subscribe to `GET /tasks/{id}/events` with `Last-Event-ID` set to the last
   processed sequence number. Deduplicate by `task_id` and `seq`. On 410,
   reload the snapshot and resume from its cursor. Close the stream after a
   terminal event. Disconnecting does not cancel the task.
3. Submit `{"answer":"…"}` to `POST /clarifications/{id}/answer` when prompted.
   Use `POST /tasks/{id}/cancel` to request cancellation. A write already
   executing may refuse cancellation.
4. When `runtime_status` is `awaiting_approval`, fetch
   `GET /tasks/{id}/approvals` for pending requests. Session tasks can display
   `waiting_approval` in `status`. Present the proposed action to the user.
   Send their `decision` (`approve` or `reject`) and the original `operation_hash`
   to `POST /approvals/{id}/decision` within ten minutes.

Edit a draft with `PATCH /tasks/{id}/drafts/{draftId}` using its `version` as
`expected_revision`. After edits, get a new approval. If `SOURCE_CHANGED`
occurs, regenerate the preview. For `VERIFY_IN_MSH`, check MSH before taking
further action. A chat response cannot confirm an external write.

### Grading attachments

Upload each file as multipart field `file` to `POST /files`. Include up to
five distinct, owned file IDs in the same message. The size limit is 2 MiB
per file. Grading accepts PNG, JPEG and PDF. Specify the mapped class,
assignment and student. Approval of `grade_homework` sends the files to MSH.
Check `receipt.submissionId` and `receipt.recognized` separately.

## Information spaces

Fetch `GET /spaces/{id}` and then `GET /spaces/{id}/events` using its `seq`
as the cursor. For these events, `task_id` identifies the space.
Reload schemas and affected views on `schema.updated`. Refresh records and
pending items on `facts.updated`.

Use stable field IDs as keys in `arguments`. View actions use the current
view revision as `expected_revision`. Fact resolution uses the fact revision.
On 409 reload the resource and let the user review it. Record `values`
contain confirmed entries. Preserve `kind` and `status` separately so
inferences and plans remain identifiable.

## School accounts

- `POST /school/teachers` creates an account in the administrator's school.
  Self-registered teachers use `POST /school/bind` with a one-use code from
  `POST /school/invite`. Codes expire after 24 hours or on replacement.
- `POST /school/imports` accepts a multipart `file` and optional `model` for
  column identification. Use a formula-free `.xlsx` up to 1 MiB. The first
  sheet can have at most 26 columns and 50 teachers. Include 账号 (account).
  Without 姓名 (name), the account is used as the name.
- The original administrator reviews the preview, then sends `{"confirm":true}`
  to `POST /school/imports/{id}/confirm` within ten minutes. Initial passwords
  appear once. `pending` lists workbenches awaiting enrollment. Repeating the
  confirmation returns 409.
- `POST /workbenches/{id}` accepts `{}` for `MSH` or `MC`. Only teachers and
  administrators bound to a registered school can launch its workbenches.
  Open the returned URL in the signed-in browser.

### Reviewing revisions

- Messages accept an optional owned `space_id`. The server verifies ownership
  before submission. Task snapshots can include a summary, timestamps and steps.
- A fact with `proposal` retains its old status and value. Review the proposed
  value and evidence. The pending endpoint includes these facts even when the
  prior value is confirmed. Send the current fact revision to resolve it.
- `POST /facts/{id}/resolve` accepts `undo` for the last eligible decision.
  For a same-row batch, include an array of additional `{id, expected_revision}`
  pairs in `related`. Confirm or undo only independent factual entries together.
  A conflict rolls back the whole transaction.
- `GET /spaces/{id}` includes optional `changes` and `archived` lists.
  `POST /spaces/{id}/review` takes the space's `expected_revision`, proposal
  `id` and `decision` of `confirm` or `reject`. Use `restore` with an archived
  row ID to restore it. Column proposals only add optional fields.
- `POST /models/{id}/share` requires the registered school administrator's
  personal configuration, its `expected_revision`, the current
  `grant_revision` and boolean `enable`. Members can use `school-default`
  while the grant remains valid. Changes to the source model revoke access.
- For MSH grading, include a verified display `label` alongside each mapped
  student’s `id` and `externalId` in CT_SCOPE. The current message must
  identify a unique mapped student. A matched name never replaces approval.

## Reply language

When submitting messages, tasks or clarification answers, the web client
sends its selected locale in the optional Accept-Language header. The gateway
maps en-US, zh-CN and zh-TW to fixed reply instructions. Other values use the
language of the user's message. Original evidence and request identifiers
keep their original values.

## CampusTrace

Under /api/v1, GET /trace returns preferences, revisions, effective grants,
visible members, connections without credentials and pending proposals.
POST /trace/action takes {revision, action}. Use revision for preferences
and schoolRevision for school mutations. Reload on 409. POST /trace/catalog
takes {source} and POST /trace/read takes {kind}. All require a session and
writes retain CSRF protection. See [OpenAPI](../packages/contracts/openapi.yaml)
and the [operator guide](campustrace.md).

## CampusRelay

All routes are relative to `/api/v1` and require a session plus the usual CSRF headers on writes. Class routes resolve the caller on the server: the class must belong to the caller's school; a `ClassMember` row must be `active` and not past `untilAt`; otherwise 403. A same-school `SCHOOL_ADMIN` without a member row is treated as `HOMEROOM` (synthetic empty id, cannot be assigned tasks). `listClasses` always returns a valid `myRole` and includes same-school classes without a member row for administrators.

- `GET /classes`, `POST /classes`, `GET /classes/{id}`, `PATCH /classes/{id}` — class list/create/view/update. Non-members and other schools receive 403; class creation is limited to teachers and school administrators.
- `POST /classes/{id}/members` adds a member by username; `PATCH /classes/{id}/members/{memberId}` updates role, label or active state.
- `GET /relay/templates` lists the seven built-in duty templates; `GET /relay/demo` returns the four binary rules, the normal/post-scan-swap pair, the default equipment-return flow and their metrics; `POST /relay/verify` runs a rule against `first169` or `all181` scenarios and returns metrics (false pass / false reject / needs evidence / automatic coverage), counterexample pairs with the cheapest next check, and edit candidates with before/after workload.
- `GET|POST /classes/{id}/rules` reads the active rule version (or the template default when none is saved) or saves a new version. `status: "active"` (default) supersedes the previous active version; `status: "draft"` adds a version without changing the active rule or falling back to defaults. Saving requires a teacher.
- `GET|POST /classes/{id}/tasks`, `GET /classes/{id}/tasks/{taskId}` and `POST /classes/{id}/tasks/{taskId}/actions` drive the duty task lifecycle. Actions: `assign`, `reassign`, `start`, `submit_evidence`, `verify`, `request_help`, `report_issue`, `handover`, `rotate`, `cancel`. `submit_evidence` is allowed for the current assignee while the task is `running` or `needs_evidence` and moves it to `needs_verification`; `verify` with `pass: true` completes the task, `pass: false` sets `needs_evidence`. Illegal actions return 403 and illegal states 409.
- `GET|POST /classes/{id}/proposals`, `POST /classes/{id}/proposals/{proposalId}/transition`, `GET .../handover`, `GET|POST .../trials`, `POST .../trials/{trialId}/complete` cover improvement proposals. `createTrial` accepts `ClassMember.id` values, requires each to belong to the class and be active and unexpired (422 `UNKNOWN_MEMBER` / `INACTIVE_MEMBER`), excludes the proposer by `User.id` (409 `PROPOSER_IN_GROUP`) and compares consecutive trials by `User.id` (409 `SAME_MEMBERS`). `complete` records `efforts` (new process) and optional `original` (baseline) as `{person, start, end, role?}` plus independence flags. Entering `trial`, `pending_settlement` or `adopted` requires a teacher; adoption requires two completed trials with different `groupLabel` and distinct member sets.
- `GET|POST /relay/counter-examples` stores and reads counterexample samples. Records without `classId` are public: readable by any signed-in user, creatable only by teachers or administrators. Records with `classId` are readable only by members of that class (same-school admin included); `GET …?template=…&classId=…` checks membership and returns public samples plus that class's records, while `GET …?template=…` returns public samples only. Creating a class record requires teacher rights in that class (403 `TEACHER_REQUIRED` / `NOT_CLASS_MEMBER`).
- `GET /classes/{id}/points`, `POST /classes/{id}/points/settle`, `POST /classes/{id}/points/{entryId}/review`, `POST /classes/{id}/points/{entryId}/appeal`, `POST /classes/{id}/points/appeals/{appealId}/decide` cover the points ledger. `settle` validates references by kind: `duty` needs `taskId` of a completed class task (422 `TASK_REFERENCE_REQUIRED` / `TASK_NOT_FOUND`, 409 `TASK_NOT_COMPLETED`); `improvement` needs `proposalId` of a class proposal (422 `PROPOSAL_REFERENCE_REQUIRED` / `PROPOSAL_NOT_FOUND`, `ruleVersion` defaults to the proposal id); `verification` needs `trialId` of a class trial plus `eventRef` (422 `VERIFICATION_REFERENCE_REQUIRED` / `TRIAL_NOT_FOUND`); `public` needs `ruleVersion` and `eventRef` (422 `PUBLIC_REFERENCE_REQUIRED`). Settlement is idempotent per class, contribution and recipient. An improvement cannot be credited again by changing a version label. A changed amount conflicts. Person awards require a current member, verification requires a completed trial and class awards must name the current class. Students see their own personal entries, public class entries and only their own disputes. The latest 200 entries and 100 disputes are returned alongside full-history totals. An appeal cannot overwrite an existing dispute or target a reversal. The claimant cannot decide it. Reviewing (`approve`/`reject`) requires a teacher; approving an improvement re-checks that the proposal has two completed trials with distinct member sets (409 `INSUFFICIENT_TRIALS` / `PROPOSAL_REQUIRED` / `SELF_VERIFICATION`). Upheld appeals append a negative reversing entry and keep the original row as `reversed`; summaries count `approved` and `reversed` as pairs so the original and its reversal cancel to zero.
- `GET /classes/{id}/benefit?proposalId=…` returns net benefit or `needs_evidence`. Overlapping intervals are merged per person inside each trial, then summed across trials; missing hours or a missing original baseline yield `needs_evidence` instead of zero.
- Rule time observations are stored as `{ at: ISO-8601 }`; `window` and `order` accept that object (and a bare ISO string) so complete time evidence yields pass or fail rather than `needs_evidence`.
- Verification caps incoming rule trees at depth 12 with 128 checks, 256 total set members and 128 steps. Targets must be unique. Selecting a large target set reduces the number of candidate edits tested. Inspect `checkedRange` for actual coverage. A proposal records the exact targets used in its trial gate.
- See [OpenAPI](../packages/contracts/openapi.yaml) for request schemas.

### Class writes and retries

Send an optional stable `client_request_id` on duty, proposal and trial creation. The server scopes it by account, school, class and operation, and checks the normalized request on reuse. Replaying an unchanged request returns the existing resource. A conflicting payload returns 409. Use `expected_revision` for task actions and proposal transitions and refresh on conflict. Class detail includes `myMemberId` (empty for an administrator without an assignment identity). Only the current assignee or class teaching staff can read a duty. Teacher status requires the corresponding account type. Only the author or teaching staff may submit a proposal for approval. Staff record trial evidence and decide subsequent transitions.

## v0.6.0 compatible refinements

Duty verification records the optional note in the task payload as `reviewNote` and in its event as `note`. Earlier records can lack the field. A class member can see the feedback associated with their authorized task. Keep private staff notes out of this field.

For document lists use the exact `next_cursor` from the previous page. A foreign, removed or no-longer-pending anchor can yield 400. Start a fresh traversal in that case. The server orders by creation timestamp and ID in the same direction, reads a bounded batch at a time and skips tombstones. The existing envelope is unchanged.

## Learning feedback

Use `GET /learning/workspace` for the signed-in user's available classes or active family links. The school owner administrator (`School.adminId`) provisions a student or parent via `POST /learning/accounts`. A class teacher confirms the guardian relationship in the school's process before `POST /classes/{id}/learning/invite`. The designated parent alone can accept the unexpired code at `POST /learning/accept`. Either a class teacher or the linked parent can revoke the binding using its current revision. Deactivating or expiring class membership revokes family links; accepting a new invitation is required after re-enrolment.

Class teachers use `POST /classes/{id}/learning/preview` with a manual or authorized MSH source, selected students and role-specific notes. Publish the identical reviewed draft and preview receipt with a `client_request_id` at `/classes/{id}/learning/publish`. A replay returns the original publication. If the source, recipients, active links or base version changed, review a new preview before retrying. Supply `replaces` to supersede an earlier version of the same source.

`GET /classes/{id}/learning` paginates the role projection. Students see only their own deliveries. Parents supply the linked `childId`. `POST /classes/{id}/learning/ask` uses that same scope and bounded records. The server selects the intent and evidence without sending the question to a model. Acknowledgement records a student or a parent's own receipt. Learning actions use the current recipient revision and a request ID. The learning state machine and a teacher's explicit assessments control verification. See the [OpenAPI document](../packages/contracts/openapi.yaml) for request and response schemas.

## Rule simulation

`POST /classes/{id}/twin` compares a versioned rule with a structured candidate using a fictional plan. It returns scheduling, workload, verification, projected points and uncertainty. This operation is read-only. Teachers can list versions at `GET /classes/{id}/rules/history`, submit a verified candidate to the ordinary proposal and trial workflow, or restore an eligible old version with `POST /classes/{id}/rules/rollback`. Rollback creates a version and audit record in the class transaction.

## CampusEconomy

Under `/api/v1/classes/{id}/economy`, use a teacher session, current school/class access and normal write protection. See [generated schemas](../packages/contracts/openapi.yaml) and [typed inputs](../packages/contracts/src/economy.ts).

| Verb and suffix | Behavior |
|---|---|
| GET | `priority` selects labor, potential, rework, supervision, handover, missing or frequency. `period` selects week, month or all. Returns at most 24 recently updated proposals and signals bounded samples. The task sample uses creation time. |
| POST `/compare` | Up to 12 estimates or simulations with the same origin and baseline for dominance. No accounting writes. Global 128 KiB body limit applies first. |
| POST `/records` | Supply proposalId, client_request_id, expected_revision (zero initially), reason and action. Observe with a trial scenario. Confirm separately with latest digest and completeLabor set to true after checking omissions. A correction is a new observation. |
| GET `/records` | Required proposalId and optional exclusive revision before. Follow next for earlier pages of five. |
| POST / GET `/experiments` | Save a scoped idempotent study or export the newest 200 records as JSON. No eligibility effect. |

Use integer seconds from the start of each run for activities. Raw Relay trial timestamps remain milliseconds. Cash and reference time values use integer minor units, with null for missing values. Retry identical writes with the same request ID after transport loss. Refresh on 409, correct invalid scope on 422, never retry a 403 with model-supplied identities. Original `/benefit` shows the submitted trial intervals, excluding corrections. Use the economy dashboard for current eligibility. Existing proposal transitions now require signed evidence before pending settlement. Improvement points require adoption, positive net labor, acceptable risk and quality, and actor confirmation.
