# CampusTalk · 校语

English | [简体中文](README_zh.md)

**v0.5.0 · build 26010201** · Builds on [CampusTrace Harness](docs/campustrace.md) with **CampusRelay**: a duty workspace (today's duties, handover, help requests, verification), a restricted rule and 181-case counterexample engine, the “One record, two outcomes” comparison view, a proposal → trial → adoption state machine, a four-kind collaboration points ledger and net-benefit accounting. See [docs/aiy/STATUS.md](docs/aiy/STATUS.md) for status and [docs/aiy/RELEASE_v0.5.0.md](docs/aiy/RELEASE_v0.5.0.md) for upgrade notes.

CampusTalk is a school workspace for teachers, students and administrators.
A teacher can follow homework accuracy over time, inspect the evidence behind a
suggested review topic and decide whether to add it to a study plan.

![Math review in CampusTalk, with an accuracy chart and three items awaiting review. All data is fictional.](docs/assets/space.png)

## Language settings

Use the language menu on the sign-in page or open **Settings** in the sidebar.
You can switch between **English**, **简体中文** and **繁體中文** while writing a message. Your draft stays open. This browser remembers your choice across accounts when local storage is available.

**System default** follows the first supported language in your browser list. English variants use English. Chinese with the Hant script or a TW, HK or MO region uses Traditional Chinese. An explicit Hans script selects Simplified Chinese. Other Chinese variants and unsupported lists default to Simplified Chinese.

Dates, speech recognition and read-aloud use the selected locale when supported by the browser. New AI requests ask for replies in that language unless you specify another one. Responses depend on the model. Saved messages, evidence, school data and embedded MSH and MC pages retain their original content. Excel teacher imports still use the headers `账号` and `姓名`.

## Try the example

Use Node.js 24 and pnpm 10.34.10. From a terminal, run

```sh
git clone https://github.com/turtlelnc/CampusTalk.git
cd CampusTalk
pnpm install --frozen-lockfile
pnpm dev:mock --host 127.0.0.1 --port 5173 --strictPort
```

Open [Math review](http://127.0.0.1:5173/#spaces). Under **待确认** (Pending),
select the first suggestion to see its source. The demo uses fictional data in
memory. It needs no account, database or model key. Keep real data out of it.

## Run with your own database

CampusTalk is in early development. Read the [security guide](SECURITY.md)
before connecting a model or handling school records. Stop the demo first.

1. Create a dedicated MySQL 8.4 database. Copy [the example](apps/api/.env.example)
   to `apps/api/.env` and set `DATABASE_URL`. Generate two independent random
   32-byte values, encode each as 64 hex characters and use one for `APP_SECRET`
   and the other for `ENCRYPTION_KEY`. Keep `FRONTEND_ORIGIN=http://127.0.0.1:5173`.
2. At the repository root, run `pnpm generate`, `pnpm migrate` and `pnpm dev`.
   Check [API health](http://127.0.0.1:3001/api/v1/health) for `data.status` equal to `ok`.
3. In another terminal at the root, start the web app.

```sh
GATEWAY=http://127.0.0.1:3001 pnpm dev:web --host 127.0.0.1 --port 5173 --strictPort
```

Open [CampusTalk](http://127.0.0.1:5173) and register a school or a teacher
account. There are no default credentials. For PowerShell, database setup and
testing, see [Development](docs/development.md).

## Connect a school

- **Conversations and tasks.** Use the school assistant or configure a personal model under 设置 → 模型提供商. Track progress,
  answer questions and review proposed actions in the task center.
- **Information spaces.** Organize records in tables and charts. Inspect sources,
  correct entries and distinguish observations from inferences and plans.
- **Optional integrations.** With verified access to [MES-Homework](https://github.com/turtlelnc/MES-Homework)
  (MSH), teachers can draft practice sets and approve grading submissions.
  [MES-MoralScore](https://github.com/turtlelnc/MES-MoralScore) (MC) tools offer
  read-only queries for reports. Each system needs its own authorization.

## Development

[Architecture](docs/architecture.md) · [API guide](docs/api.md) ·
[OpenAPI](packages/contracts/openapi.yaml) · [Operations (中文)](docs/operations.md) ·
[Interface design](docs/design.md) · [Releases](https://github.com/turtlelnc/CampusTalk/releases)

The [development guide](docs/development.md) covers the workspace, checks and
release process. Report security concerns [privately](SECURITY.md#report-a-concern).

## License

[MIT](LICENSE)
