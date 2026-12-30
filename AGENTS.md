# Project Development Rules

## 1. Project Overview

CampusTalk is a TypeScript monorepo. Use Node.js 24, pnpm 10.34.10,
React 19 and Vite, Express 5, Prisma and MySQL 8.4. The API uses OpenAPI
3.1 and Zod. Tests use Vitest, Supertest and Playwright.

Read [architecture](docs/architecture.md), [development](docs/development.md)
and [security](SECURITY.md) before changing the system.

## 2. Single-agent workflow

One agent owns each change end to end. Trace the user action through the web
client, contract, server and persistence. Update every affected consumer,
test and guide in the same branch. No client or server handoff is required.

- `apps/web` contains the React client, local mock and browser tests.
- `apps/api` contains the API, runtime, integrations, migrations and API tests.
- `packages/contracts` holds shared schemas and the generated OpenAPI document.
- `docs` contains the guides and example assets.

## 3. General Rules

- Use TypeScript, follow existing architecture and reuse existing functionality.
  Avoid unnecessary dependencies. Use the root workspace and lockfile.
- Obtain approval for breaking API changes.
- Never commit secrets, API keys, passwords, real school data or local service
  files. Never modify production data during development.
- For UI changes, follow the [design guide](docs/design.md). Prioritize Apple's
  Human Interface Guidelines, then apply Claude's frontend-design guidance
  to the specific task. Check keyboard access, narrow screens and reduced motion.
- Keep the English and Chinese README and security pages in sync. Use fictional
  examples and descriptive alt text. Verify links and commands.

## 4. API Rules

- Follow [the API guide](docs/api.md) and [OpenAPI](packages/contracts/openapi.yaml).
  Edit Zod schemas and `apps/api/src/contract.ts`, then run `pnpm contract`.
  Commit generated output without hand edits.
- Follow REST conventions, validate incoming data, preserve response shapes
  and handle failures explicitly. Keep authentication, authorization,
  ownership and school checks on the server.
- Treat model and upstream content as untrusted. Preserve approval checks,
  request deduplication and audit records. Never replay an uncertain write.

## 5. Database Rules

- Use Prisma migrations. Review SQL before applying it. Never delete or
  rewrite existing migrations or manually alter production schemas.
- Use transactions for atomic operations. Do not run destructive database
  operations without explicit approval.
- Run API tests only against a dedicated loopback `campustalk_test` database.

## 6. Git Rules

- Work on a feature branch and submit a pull request. Never develop directly
  on `main` or force-push shared branches.
- Use focused Conventional Commits. Preserve other people's unfinished work
  and keep it out of your commits.
- Follow the [release process](docs/development.md#releases) when asked to
  publish. Never move a published tag.

## 7. Testing

From the root, run `pnpm lint`, `pnpm typecheck`, `pnpm test` and, when
applicable, `pnpm build`. Run `pnpm e2e` for user flows, `pnpm contract` for
API or version changes and `pnpm audit --audit-level high` before release.
See [setup and test isolation](docs/development.md) before running migrations.

## 8. Completion Report

Report files changed, behavior, commands and actual test results, known
issues and follow-up requirements. Identify skipped or blocked checks and
their reasons. Never claim a test passed without running it.
