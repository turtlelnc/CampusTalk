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

All routes are relative to `/api/v1` and require a session plus the usual CSRF headers on writes.

- `GET /classes`, `POST /classes`, `GET /classes/{id}`, `PATCH /classes/{id}` — class list/create/view/update. Non-members receive 403.
- `POST /classes/{id}/members` adds a member by username; `PATCH /classes/{id}/members/{memberId}` updates role, label or active state.
- `GET /relay/templates` lists the built-in duty templates; `GET /relay/demo` returns the four binary rules, the normal/post-scan-swap pair and their metrics; `POST /relay/verify` runs a rule against `first169` or `all181` scenarios and returns metrics, counterexample pairs and edit candidates.
- `GET|POST /classes/{id}/rules` reads the active rule version or saves a new one; `GET|POST /classes/{id}/tasks`, `GET /classes/{id}/tasks/{taskId}` and `POST /classes/{id}/tasks/{taskId}/actions` drive the duty task lifecycle. Allowed actions depend on the caller's role and the task status; invalid actions return 403, illegal transitions 409.
- `GET|POST /classes/{id}/proposals`, `POST /classes/{id}/proposals/{proposalId}/transition`, `GET .../handover`, `GET|POST .../trials`, `POST .../trials/{trialId}/complete` cover improvement proposals. Entering `trial` or `adopted` requires a teacher; adoption requires two completed trials from distinct member sets.
- `GET /classes/{id}/points`, `POST /classes/{id}/points/settle`, `POST /classes/{id}/points/{entryId}/review`, `POST /classes/{id}/points/{entryId}/appeal`, `POST /classes/{id}/points/appeals/{appealId}/decide` cover the points ledger. Settlement is idempotent by business key scoped to the class; upheld appeals append a negative reversing entry and keep the original row.
- `GET /classes/{id}/benefit?proposalId=…` returns net benefit or `needs_evidence`.
- See [OpenAPI](../packages/contracts/openapi.yaml) for request schemas.
