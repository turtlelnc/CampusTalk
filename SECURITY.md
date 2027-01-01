# CampusTalk security and responsible use

English | [简体中文](SECURITY_zh.md) · [README](README.md)

CampusTalk is early-stage software. **Codex GPT6.3-Astra** assisted with
development. AI-generated code and documentation can contain mistakes.
Automated tests and AI assistance provide no assurance of an independent
security audit. Review the exact revision and school policy before using real
student records. Start with fictional data.

## Where information goes

| Action | Data and safeguards |
| --- | --- |
| Start a conversation | The selected provider can receive the prompt, recent messages, class context, a space index and tool results. Minimize identifiers and check the provider’s retention and training terms first. |
| Use voice input or read aloud | The browser may use a network speech service. Check device policy and review the transcript before sending. |
| Import teachers | Optional model-assisted column mapping sends spreadsheet headers. Keep names and secrets out of headers. Verify the preview and distribute initial passwords privately. |
| Submit work for grading | Attachments are stored in MySQL. After approval, CampusTalk sends selected files to MSH, which may call its own model and automatically review results. Check the student, assignment and files first. |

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
