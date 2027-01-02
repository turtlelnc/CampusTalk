# Development

[English README](../README.md) · [中文说明](../README_zh.md) · [Architecture](architecture.md)

Use Node.js 24 and pnpm 10.34.10. Run commands from the repository root.
Install once for all three packages using the [root lockfile](../pnpm-lock.yaml).

```sh
pnpm install --frozen-lockfile
pnpm generate
```

The [local demo](../README.md#try-the-example) loads `apps/web/mock/server.ts`
only in Vite's mock mode. Stop it before starting the full app on the same port.

## Adding a language

1. Register the BCP 47 locale and its native display name in [i18n.ts](../apps/web/src/i18n.ts). Extend `browserLocale` and map the locale to its translation column in `tr`. The language menu uses this registry. The local storage key is `campustalk.language`.
2. Extend each entry in [messages.ts](../apps/web/src/messages.ts). Simplified Chinese is the lookup key. The current columns are English and Traditional Chinese. Translate interface text at render time. Keep route identifiers, user content, evidence, API keys and spreadsheet column names stable.
3. Add a fixed language instruction in [runtime.ts](../apps/api/src/runtime.ts) and update the [header documentation](api.md#reply-language). Keep raw header values out of model prompts.
4. Extend [locale tests](../apps/web/src/i18n.test.ts) and [browser checks](../apps/web/e2e/language.spec.ts). Run `pnpm test` and `pnpm e2e`. Verify the mobile sign-in form, draft retention, browser fallback and persistence after reload. The existing Playwright suite defaults to zh-CN. Override the locale within each additional language suite.

## Local database and API

On a trusted MySQL 8.4 instance, create an isolated development database.

```sql
CREATE DATABASE campustalk CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

Give a dedicated account access to this database. Copy
[the template](../apps/api/.env.example) to `apps/api/.env` once. Keep any
existing configuration. Use a password manager or run the following command
twice in a private terminal to generate independent secrets.

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

| Setting | Development value |
| --- | --- |
| `DATABASE_URL` | `mysql://USER:PASSWORD@127.0.0.1:3306/campustalk` with URL-encoded credentials |
| `APP_SECRET` | First random value, for session token digests |
| `ENCRYPTION_KEY` | Second random value, exactly 64 hex characters |
| `FRONTEND_ORIGIN` | `http://127.0.0.1:5173`, without a trailing slash |

Check that shell variables are not overriding the database URL. Review
[the migrations](../apps/api/prisma/migrations) before running them. The
standalone API can listen on all interfaces. Restrict network access.

```sh
pnpm migrate
pnpm dev
```

In another terminal, run `curl http://127.0.0.1:3001/api/v1/health`.
A successful database probe returns `"status":"ok"` in `data`.
Model connectivity requires a separate test.

## Connect the browser

Vite reads `GATEWAY` from its process environment and proxies `/api` during
development. Keep API keys out of client settings.

**Bash**

```sh
GATEWAY=http://127.0.0.1:3001 pnpm dev:web --host 127.0.0.1 --port 5173 --strictPort
```

**PowerShell**

```powershell
$env:GATEWAY = "http://127.0.0.1:3001"
pnpm dev:web --host 127.0.0.1 --port 5173 --strictPort
```

Visit [the web app](http://127.0.0.1:5173). If a write returns 403, compare
the browser's origin with `FRONTEND_ORIGIN`. `localhost` and `127.0.0.1` are
different hosts. See [operations](operations.md) for accounts, provider
setup, optional workbenches and Compose.

## Test in isolation

Create a separate empty database named `campustalk_test` on a local MySQL
server. Use a **new terminal** with credentials restricted to that test
database. Replace the placeholders below before running the commands.

```sh
export DATABASE_URL='mysql://TEST_USER:TEST_PASSWORD@127.0.0.1:3306/campustalk_test'
pnpm migrate
pnpm contract
git diff --exit-code -- packages/contracts/openapi.yaml
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm audit --audit-level high
```

Vitest can read `apps/api/.env.test.local`. Prisma migration commands do not
load that file automatically. Use the same explicit shell URL for both.
Close the test terminal afterwards. For intentional contract changes,
review and stage the generated diff before checking for drift.

The root commands cover both apps. For a single suite use
`pnpm --filter @campustalk/web test` or `pnpm --filter @campustalk/api test`.
The web build goes to `apps/web/dist`. The compiled API entry point is
`apps/api/dist/apps/api/src/server.js`.

### Browser tests

```sh
pnpm --filter @campustalk/web exec playwright install chromium
pnpm e2e
```

With an existing browser, skip the download and run `SYSTEM_CHROME=1 pnpm e2e`
for Google Chrome or `CHROMIUM_PATH=/usr/bin/chromium pnpm e2e` for Chromium.
Playwright starts its own mock on `127.0.0.1:5272`.
Keep that port free and exclude loopback addresses from any proxy.

## Releases

CampusTalk uses [Semantic Versioning](https://semver.org/). During `0.y.z`
development, use a patch for compatible fixes and a minor for new features
or breaking changes. Document any migration in the release notes.

1. Set `version` in the [root manifest](../package.json) to `MAJOR.MINOR.PATCH`
   and keep `buildNumber` in the `YYMMDDnn` form (it only distinguishes builds of
   the same semantic version; a smaller new build number is not a downgrade).
   Use `-rc.1` and subsequent numbers for release candidates. Run `pnpm contract`
   to sync OpenAPI `info.version`. The API route prefix `/api/v1` is independent.
2. Review the [CI checks](../.github/workflows/ci.yml), test the exact commit
   and open a PR with changes, migration steps and results.
3. Tag the verified revision as `vMAJOR.MINOR.PATCH`. Publish notes with the
   revision and known limits. Mark only a regular release as Latest.
   Keep release candidates as prereleases and do not reuse tags. Published tags
   are immutable: if a review requires fixes after release, land them in a
   follow-up PR and publish a new patch version only after the new commit is
   re-verified. An existing Release must not be cited as evidence for a newer
   commit that it does not point to.
4. Keep the delivery records in [docs/aiy/STATUS.md](aiy/STATUS.md),
   [EVALUATION.md](aiy/EVALUATION.md) and [SECURITY.md](aiy/SECURITY.md) current:
   record the exact commands, their real results, skipped checks and review
   fixes. Current checkpoints and benchmark records are in [long-run](engineering/long-run/CURRENT_STATE.md). The v0.5.0 tag history is in
   [RELEASE_v0.5.0.md](aiy/RELEASE_v0.5.0.md).

## Browser integration

Run `pnpm e2e` for the in-browser mock. Run `pnpm e2e:live` separately after migrating a local MySQL 8.4 database named `campustalk_test`. The latter starts Express on 127.0.0.1 port 3282 and Vite on port 5282. Do not start existing servers on those ports. Install Chromium with `pnpm --filter @campustalk/web exec playwright install chromium`. To use a local binary, set `CHROMIUM_PATH`. Each run creates a fictional school and distinct test logins with a random per-run password. Keep this database disposable. Rows remain for investigation. The fixtures use no model, MSH or MC credentials. The [tests](../apps/web/live) cover changing membership, evidence, trial review and append-only points reversal.
