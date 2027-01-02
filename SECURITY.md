# CampusTalk security and responsible use

English | [简体中文](SECURITY_zh.md) · [README](README.md)

CampusTalk is early-stage software. **Codex GPT6.3-Astra** assisted with
earlier development; the V0.5.0 work and its review fixes were produced with
**DeepSeek Harness (DeepSeek V4 series)** and then statically reviewed by Codex
on PR #20 (see `docs/aiy/DISCLOSURE.md`). AI-generated code and documentation
can contain mistakes. Automated tests and AI assistance provide no assurance of
an independent security audit. Review the exact revision and school policy
before using real student records. Start with fictional data.

## Where information goes

| Action | Data and safeguards |
| --- | --- |
| Start a conversation | The selected provider can receive the prompt, recent messages, class context, a space index and tool results. Minimize identifiers and check the provider’s retention and training terms first. |
| Use voice input or read aloud | The browser may use a network speech service. Check device policy and review the transcript before sending. |
| Import teachers | Optional model-assisted column mapping sends spreadsheet headers. Keep names and secrets out of headers. Verify the preview and distribute initial passwords privately. |
| Submit work for grading | Attachments are stored in MySQL. After approval, CampusTalk sends selected files to MSH, which may call its own model and automatically review results. Check the student, assignment and files first. |
| Run duties, trials and points (CampusRelay) | Class membership, duty events, rule versions, proposals and trial time records, points ledger entries and appeals, and counterexample samples are stored in MySQL. Teachers, administrators and assigned students can read their own class; other classes and schools receive 403. The model never writes points, decides appeals or changes an active rule. |

Obtain the required permissions for minors’ data. Define who can access,
export and delete messages, files, task events, audit records and backups.
Deleting a conversation marks it deleted. It does not purge all related data.
There is no automatic retention job.

## Before authorizing an action

- A registered school name is self-declared. Verify the organization and
  identities independently. Bind accounts by verified IDs and grant only the
  classes, assignments and students required. Keep single-use invitations private.
- Treat text from models, files and other systems as untrusted. Review the
  source and every proposed change. Use the recorded result to confirm success.
  Keep human oversight of grading and disciplinary decisions.
- `MSH_PUBLISH=false` disables assignment publishing. **Approved grading can
  still upload files.** MC tools are read-only. If the source changes, request
  a new preview. If an operation times out or returns `VERIFY_IN_MSH`, inspect
  the upstream record and audit trail before taking further action. Repeating a
  submission can duplicate work.

## Protect the installation

- Restrict access to trusted machines. The standalone API can listen on all
  interfaces. Use HTTPS and `NODE_ENV=production` for real deployments. Set
  `FRONTEND_ORIGIN` exactly. Keep the development server and mock data isolated.
- Sessions expire after eight hours. The API uses HttpOnly, SameSite=Strict
  cookies with Secure in production, a server-side token digest and origin and
  header checks on writes. Cookies on one host can cross ports. Run only
  trusted services on that host.
- Keep `.env`, `.campus-services`, logs and database copies out of Git.
  Generate separate secrets. AES-256-GCM protects stored model keys and linked
  credentials. Ordinary records and file contents need separate storage and
  backup protection. Back up `ENCRYPTION_KEY` separately and test restoration.
- On suspected exposure, restrict access, revoke affected provider keys and
  sessions at their source, and review access records. Removing environment
  variables alone leaves saved provider settings in the database. Plan a
  migration before replacing the encryption key to avoid losing access.

## Report a concern

Contact the maintainer privately or use your school's security contact for a
deployment incident. If you have no private channel, [open an issue](https://github.com/turtlelnc/CampusTalk/issues/new)
asking only how to reach the maintainer privately. **Do not disclose the issue
details there.** Send the affected tag or commit, impact, expected and observed
behavior and minimal steps using synthetic data in private. Omit secrets,
cookies, personal information and raw logs.

See the [operations guide](docs/operations.md) and [MIT license](LICENSE).

## Shared models and memory

Sharing a model authorizes members of that school to use the administrator's
provider account and quota. Check consent, provider retention and cost limits
before sharing. Stop sharing before changing providers. Existing requests may
still finish. Records, excerpts and historical approvals are stored separately
from chat deletion. Archiving a row preserves its data. The service does not
automatically erase imported information when a school mapping is revoked.

## CampusTrace

Review model, connector and catalog endpoint allowlists before deployment.
Restrict outbound network access and use narrowly scoped tokens. Connector
credentials are encrypted and bound to the school, type and endpoint.
Delegating connectors grants access to their data. Connected content and
plugin prompts are untrusted. Inspect drafts before sending. Enabled memories,
recalled messages and tool results may reach the chosen provider. Keep
sensitive records out of preferences and chat. See [limits](docs/campustrace.md).

## CampusRelay

- **Class membership is checked on the server for every class route.** The class must belong to the caller's school. A member must be active and, when a term end is set, not expired; otherwise the API returns 403. A same-school `SCHOOL_ADMIN` without a `ClassMember` row is still treated as homeroom (synthetic id, cannot be assigned tasks), so administrators can list and open classes they were not added to, while other schools cannot.
- **Counterexample samples are separated into public and class records.** A record with no `classId` is public: any signed-in user may read it and only teachers or administrators may create it. A class record is readable only by members of that class (or a same-school administrator); listing with `classId` checks membership first, listing without it returns public samples only. Creating a class record requires teacher rights in that class (403 `TEACHER_REQUIRED` / `NOT_CLASS_MEMBER`).
- **Trials validate real class members.** `createTrial` takes `ClassMember.id` values, requires every id to belong to the class (`UNKNOWN_MEMBER`), be active and unexpired (`INACTIVE_MEMBER`), excludes the proposer by `User.id` (`PROPOSER_IN_GROUP`) and compares consecutive trials by `User.id` so renaming a group with the same people fails (`SAME_MEMBERS`). Adoption and improvement-point review repeat the distinct-member-set check; entering `trial`, `pending_settlement` or `adopted` requires a teacher.
- **Draft rules never deactivate the active rule.** `saveRule` supersedes the current `active` version only when the new version is `active`; a `draft` adds a version without changing behaviour or falling back to defaults. Proposals and model tools never change the active rule.
- **Points require typed references.** Duty points need a completed class task (`TASK_REFERENCE_REQUIRED` / `TASK_NOT_FOUND` / 409 `TASK_NOT_COMPLETED`); improvement points need a class proposal (`PROPOSAL_REFERENCE_REQUIRED` / `PROPOSAL_NOT_FOUND`, `ruleVersion` defaults to the proposal id); verification points need a class trial id plus an evidence reference; public points need a rule version plus a goal reference. Business keys are scoped to the class and include those references, so retries are idempotent. Reviewing an improvement requires two completed trials with distinct member sets and applies the anti-self-verification checks. Upheld appeals append a negative reversing entry; summaries count `approved` and `reversed` as pairs so the original and its reversal cancel to zero. Pending or rejected entries never count.
- **Returned tasks can be resubmitted only by their assignee.** `submit_evidence` is allowed in `running` and `needs_evidence`; the task goes back to `needs_verification` for teacher review. Other members receive 403.
- **Net benefit is computed per trial.** Overlapping intervals are merged per person inside each trial, then summed across trials, so reused placeholder names or zero start times in different rounds cannot understate savings. Missing hours or a missing original baseline yield `needs_evidence` rather than zero.
- New tables (`ClassRoom`, `ClassMember`, `RelayTask`, `RelayEvent`, `WorkflowRule`, `ImprovementProposal`, `TrialRun`, `PointLedger`, `PointAppeal`, `CounterExample`) come from migration `20270101192550_relay_v05`; it only adds tables and contains no destructive statements. See [docs/aiy/SECURITY.md](docs/aiy/SECURITY.md) for the full matrix and [docs/aiy/STATUS.md](docs/aiy/STATUS.md) for the review fixes and test evidence.

### Concurrency and visibility

A staff assignment requires a teacher account or school administrator. Students see assigned duties, their own points and public class points. Disputes are claimant-scoped for students. A claimant cannot decide the appeal. Verify uncertain publications directly in the source system. A restart interrupts transient work without replay. Only use fictional, de-identified examples for public counterexamples.

## Learning feedback and family links

A school teacher must verify guardianship under the school's policy before issuing a code to a designated parent account. Keep the code private. The API binds the code to that account and child, checks expiry and active membership, and rechecks the binding on each request. A revoked link closes subsequent access to the affected child. The parent's dashboard and record questions use authorized projections. The student AI review is an editable draft in the existing model interface. Sending it uses the selected model's data-handling terms. A model cannot mark a learning outcome verified or approve a rules change.

## Organizational observations

Only authorized teachers and school administrators with an effective classroom teaching role may inspect cost records, sign or export a study. Use anonymous identifiers, verify intervals against original records, and store exported JSON under approved retention controls. Revoke access at the source. Corrections invalidate old eligibility and flag booked awards for manual review. Never edit or delete a ledger row to resolve a dispute. AI tools receive scoped summaries only. Do not put identifying text in reasoning, template metadata or study feedback. No MC write is authorized.
