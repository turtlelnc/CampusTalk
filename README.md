# CampusTalk · 校语

**CampusEconomy** helps teachers check whether a change saves labor or shifts it to students. In **Class duties → Efficiency**, compare the fictional math kit handover, then verify a real trial only against authorized observations. [Walkthrough and evidence](docs/aiy/CAMPUS_ECONOMY.md) · [Candidate notes](docs/aiy/RELEASE_v0.8.0.md). Pending maintainer review. Not approved for school deployment.

English | [简体中文](README_zh.md)

**v0.8.0 · build 27010204** · Use **CampusRelay** to assign a duty, return incomplete evidence and review an appeal. Teachers can manage members, review a proposed rule and compare two trial groups without a model key. [Browser checks](docs/development.md#browser-integration) use a fictional school. [CampusTrace Harness](docs/campustrace.md) handles assisted tasks.

**Current engineering records** · [Version history](docs/engineering/long-run/CHANGELOG.md) · [Verification](docs/engineering/long-run/TEST_RESULTS.md) · [Evidence](docs/aiy/INNOVATION_EVIDENCE.md) · [Release history](https://github.com/turtlelnc/CampusTalk/releases)

Class changes are serialized and audited. A student can open assigned duties, personal and class points and their own appeals. Uncertain external writes require manual verification after restart. See [v0.5.0 history](docs/aiy/RELEASE_v0.5.0.md) for the difference between the original tag and the fixes merged through #21.

CampusTalk is a school workspace for teachers, students, parents and administrators.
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
- **Duties and handover (CampusRelay).** Open 班务与交棒 (`#relay`) for today's duties:
  seven templates, assign → start → submit evidence → verify or request more evidence
  (the assignee can add evidence and resubmit), handover and rotation. The 规则与反例
  tab shows one scan record with two outcomes (A07 scanned correctly, B01 in the cabinet),
  explains why a rule cannot decide, moves verification to hand-in, re-runs tests and
  compares old and new steps. 改进与交接 runs proposals → trials → adoption with two
  distinct member groups; 班级积分 runs the four-kind ledger with typed references
  (completed duty, proposal, trial + evidence, or rule version + goal) and append-only
  reversals that cancel in summaries. Teachers and administrators need no member row to
  act as homeroom; students only see authorized duties. Counterexample samples are public
  only when created without a class; class records stay inside the class.
- **Discovery reports.** Every version, review finding and test number in this release is
  recorded in [docs/aiy/STATUS.md](docs/aiy/STATUS.md), with fictional screenshots in
  [docs/assets/relay](docs/assets/relay/).

- **Learning feedback.** At `#learning`, the teacher previews each role's feedback before publication. Students work through their own retry and review activities. Authorized parents see a child's progress, teacher notices and evidence. See [v0.7.0 release notes](docs/aiy/RELEASE_v0.7.0.md).
- **Class simulator.** Open **Duties and handover → Class simulator** to compare fictional workloads and counterexamples before proposing a rule change.

![CampusRelay comparison view: one scan record with two cabinet outcomes, highlighting that A07 became B01. Fictional data.](docs/assets/relay/compare-181.png)

## Development

[Architecture](docs/architecture.md) · [API guide](docs/api.md) ·
[OpenAPI](packages/contracts/openapi.yaml) · [Operations (中文)](docs/operations.md) ·
[Interface design](docs/design.md) · [Releases](https://github.com/turtlelnc/CampusTalk/releases)

The [development guide](docs/development.md) covers the workspace, checks and
release process. Report security concerns [privately](SECURITY.md#report-a-concern).

## License

[MIT](LICENSE)
