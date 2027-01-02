# CampusTalk 交付状态

v0.8.0 候选版见[组织效率演示、实验和评分映射](CAMPUS_ECONOMY.md)与[验证及发布边界](RELEASE_v0.8.0.md)。以下保留此前记录。

[当前工程状态](../engineering/long-run/CURRENT_STATE.md) · [版本与回退](../engineering/long-run/CHANGELOG.md) · [测试](../engineering/long-run/TEST_RESULTS.md) · [创新证据](INNOVATION_EVIDENCE.md)

从 v0.5.1 起，版本快照与已发布标签分开记录。以下保留 v0.5.0 时的执行记录。

## V0.6.0（build 27010201）验证范围

班级管理、班务补证、积分申诉冲正和两组试行已通过浏览器连接隔离 API 和 MySQL 的回归。24 个 Mock 页面状态另做布局与可访问性扫描。仅使用虚构资料。真实教师可用性、模型与学校联调尚未开展。详见[命令和限制](../engineering/long-run/TEST_RESULTS.md)。

## V0.5.0（build26010201）状态记录

> 基线：`origin/main` = `4493e38`（v0.3.0 · build 27010102）。功能分支 `feat/campustalk-v0.5.0-relay`。
> 本文件如实记录逐项状态、实现位置、证据与未解决风险；已完成的与未完成的分开列出。
>
> 当前交付：PR [#21](https://github.com/turtlelnc/CampusTalk/pull/21)（审查修复版）已合并至 `main`（merge commit `ed7e7a6`）；原 PR #20 已因审查关闭。CI：`08792b5` run `53191781260` success；`b6c13a6` run `53194864527` success；合并提交 `ed7e7a6` run `53196144449` success。合并后同步的全量文档提交（`b830ec4`、`667c1fc` 等）通过仅含文档的后续 PR 合入 `main`，该 PR 的最终 head 与 CI 以 GitHub 页面为准。已发布标签 `v0.5.0` 与 Release 指向修复前的 `08792b5`，保持不动（Release 说明已加发布状态提示）。

## 执行环境

- 执行代理：DeepSeek Harness（DeepSeek V4-Pro → 后续回合切换为 DeepSeek Flash）单代理，2027-01-02。
- Node.js v26.14.0、pnpm 10.34.10（全局安装）、MySQL 8.4.0 Community Server（便携 zip，经用户确认后安装到 `%LOCALAPPDATA%\mysql84`，服务 127.0.0.1:3306，隔离库 `campustalk` 与 `campustalk_test`）。此前本机实际未检出任何 MySQL/MariaDB 安装。
- 未使用真实学校数据、未接触 OurTeacher 会话或生产库。所有测试数据为虚构。
- 未下载任何新的 npm 依赖；`pnpm install --frozen-lockfile` 仅使用既有锁文件。

## V4 教研

| 需求 | 状态 | 实现位置 | 证据 | 未完成/风险 |
| --- | --- | --- | --- | --- |
| V4-01 统一入口、准确取数 | 部分完成 | 既有 `apps/web/src/Chat.tsx`、`apps/api/src/campus.ts`；首页推荐与自然语言入口沿用 v0.3.0 | 全量 API 测试 96 通过（含既有 44） | 未新增「按学校/班级/学科/作业选择器」的前端重设计；仍使用既有授权映射与对话方式 |
| V4-02 模型拿到完成任务所需的证据 | 部分完成 | `apps/api/src/tools.ts`：`get_common_mistakes` 返回全部复核错题的题号与去重错误人数并附班级知识点/错因，界面题表仍展示前 20 题；`get_assignment_stats` 保留完整统计；新增 `run_rule_verification`、`list_class_tasks` 等只读/草稿工具 | `tests/gateway.test.ts` 等回归通过 | 未接入 DeepSeek V4-Pro thinking 模式的连续工具轮次；未做上游 MSH/MC 真实联调 |
| V4-03 生成、审批、执行、复盘 | 部分完成 | `apps/api/src/lesson.ts`（`buildLessonPlan` 按时长精确分配、可选题、明确取舍）；`tools.ts` `create_lesson_plan` 接受 `duration`/`focus`；既有审批/草稿/源变更复核逻辑保留 | `tests/lesson.test.ts` 6 例通过 | 复盘提醒、AI 生成新题与原题重练的完整 UI 未做成；前端方案编辑器未扩展 |
| V4-04 事实修订与可观测性 | 沿用既有 | `apps/api/src/space.ts`、`memory.ts`、`intelligence.ts` | 既有 `gateway.test.ts` 中「跨会话更正 70%→82% 后依赖失效」等用例通过 | 本次未新增跨会话 UI 改动 |

## V5 班务与交棒

| 需求 | 状态 | 实现位置 | 证据 | 未完成/风险 |
| --- | --- | --- | --- | --- |
| V5-01 日常工作台 | 大部分完成 | `apps/api/src/relay/service.ts`（班级/成员/任务/事件/动作）、`relay/templates.ts`（7 个模板）、`apps/api/src/http/relay.ts`、`apps/web/src/Relay.tsx` 今日班务 | `tests/relay-routes.test.ts` 任务生命周期与需补证用例通过 | 周期任务仅存储 `recurrence` 字段，尚无后台定时器按重复规则建单；提醒推送未实现；请假替补、轮换仅保留数据字段，没有独立 UI 流程 |
| V5-02 接班人验收工作方法 | 大部分完成 | `service.ts` 提案生命周期（proposed→pending_approval→trial→pending_settlement→adopted/rejected/paused/superseded）、`createTrial`（成员集合与提案人校验）、`handoverCard`（干净上下文）、`completeTrial`（独立性与工时） | 集成测试「提案→审批→试行→两次独立验收→采纳」通过 | 独立性标记由提交者填写，尚无系统级核验「实际成员」与教师介入审计；试行回放（已记录样本）未做 |
| V5-03 受限规则与反例查找 | 完成（引擎） | `relay/rule.ts`（Zod 有限操作集合、三态裁决）、`relay/optimize.ts`（反例对、下一项检查、删除/合并/移动编辑、候选预算）、`relay/cases.ts` | `tests/relay-engine.test.ts` 35 例通过；`/relay/demo` 与 `/relay/verify` 共用引擎；时间观测（`at`）统一为 `{ at: ISO }`，`window`/`order` 兼容对象与裸 ISO | 「口语班规→结构化规则」的自然语言编译未实现为独立解析器（由模板/模型候选 + 人工编辑构成）；未做压力/规模测试 |
| V5-04 181 个情形 | 完成 | `relay/cases.ts` 生成 181 例；`tests/relay-engine.test.ts` 独立断言 168/12、24/0、12/0、0/0 及 169→181 转折 | 35 例测试全绿；变体 3 套/17 套/自定义编号规模公式验证；第二模板作业收发（重复提交、豁免、名单修订）验证 | 真实手机扫码、真实 MSH 汇总来源未联调，均为虚构场景 |
| V5-05 四类协作积分 | 完成（后端+前端） | `relay/points.ts`（纯逻辑）、`service.ts` `settlePoints`/`reviewPoints`/`appealPoints`/`decideAppeal`、`Relay.tsx` 班级积分页 | 集成测试：幂等同键、审核、申诉、冲正负值追加、个人/小组/公共不重复计入；汇总对 `approved`/`reversed` 成对计入使 +2 与 −2 相抵为 0；履职需已完成班务、改进需提案、验证需试行与依据引用、公共需规则版本与目标引用（服务端强校验） | 「待解锁」公共奖励目标管理（可解锁活动选项）未做成独立 UI；防刷分规则为确定性检查 + 人工复核，不是全自动裁决 |
| V5-06 团队实际收益 | 完成（纯逻辑+接口） | `relay/benefit.ts`、`service.ts` `benefitFor`、`Relay.tsx` 核算净收益按钮 | 测试 A 净节省 5、测试 B −1、每轮内去重后跨轮汇总（12→8 与 12→7 得 9）、同轮重叠去重、并行计入、零基线禁止百分比、缺基线待补证 | 缺工时按待补证处理（不补零）；一次性改造成本由调用方传入 `oneTime`，前端表单目前只录新/旧流程人分钟 |

## 前端、契约、数据库

- 前端：`apps/web/src/Relay.tsx`（今日班务 / 规则与反例对照 / 改进与交接 / 班级积分）、`relay.css`（语义令牌、深色模式、`prefers-reduced-motion`、44px 触控目标、窄屏 4 列对照格）。`main.tsx` 新增 `#relay`、`#points` 路由与侧栏入口。三语资源同步（简体中文为键，英文与繁体中文补齐）。
- 契约：`packages/contracts/src/index.ts` 新增 relay 规则/场景/任务/提案/试行/积分 schema 与输入注册；`pnpm contract` 重新生成 `packages/contracts/openapi.yaml`（`info.version` 0.5.0，新增 14 条 relay 路径）。
- 数据库：`apps/api/prisma/migrations/20270101192550_relay_v05` 新增 10 张表（ClassRoom、ClassMember、RelayTask、RelayEvent、WorkflowRule、ImprovementProposal、TrialRun、PointLedger、PointAppeal、CounterExample，含唯一键与索引）。已审阅 SQL：纯新增、无破坏性变更。既有迁移未改。
- 版本：根 `package.json` `0.5.0` / `buildNumber` `26010201`；`Trace.tsx` 关于显示、README、docs/campustrace.md 同步。

## 已知未完成 / 局限（如实披露）

1. 未进行真实大模型（MSH/MC/DeepSeek）在线联调；API 测试使用 fixture provider。
2. 既有 Playwright 套件 21 个用例通过（系统 Chrome，修复后复跑仍通过）；新增 Relay 页面的自动化用例尚未纳入 `pnpm e2e` 套件，仅以真实栈 Playwright 脚本（见验证表）验证。
3. 未实现周期任务自动建单、通知提醒、公共奖励解锁目标、语音/附件等新功能。
4. HIG 全文为插件包内中文版；本次为 Web 端转译，未做 Apple 平台认证或真机验收。
5. 对比度数值为按色彩令牌推算，未在真实浏览器用工具测量。
6. `docs/aiy/EVALUATION.md` 中的教研/班务对照实验为方法学说明，没有真实用户样本（未测）。

## 实际执行的验证（2027-01-02 本地）

| 检查 | 结果 |
| --- | --- |
| `pnpm --filter @campustalk/api test` | 10 个测试文件，96 个测试全部通过（含 `relay-engine` 35、`relay-routes` 11、`lesson` 6 与既有 44） |
| `pnpm --filter @campustalk/web test` | 2 个文件，13 个测试通过 |
| `pnpm lint` | 通过（修复后 API 29 warnings / 89 infos，0 errors；web 0 problems） |
| `pnpm typecheck` | 通过（api、web） |
| `pnpm build` | API tsc 与 web vite 构建成功 |
| `pnpm contract` | 重新生成 `packages/contracts/openapi.yaml` 无漂移，`info.version` = 0.5.0 |
| `SYSTEM_CHROME=1 pnpm e2e` | 21 个 Playwright 用例全部通过（本机已装 Google Chrome；审查修复后复跑仍 21 通过）。默认的无头 shell 版本缺失（缓存 chromium-1248 与要求的 headless shell 1260 不一致），属环境问题，非代码失败 |
| `pnpm audit --audit-level high` | 本地执行：No known vulnerabilities found |
| GitHub Actions `CampusTalk CI` | head `08792b5`：run `53191781260` success（14 步，含 contract 漂移、e2e、audit、docker build）；审查修复后 head `b6c13a6`：run `53194864527` success；合并提交 `ed7e7a6`：run `53196144449` success |
| 本地 `docker build` | 未运行（本机无 Docker Desktop）；同一构建已在 CI 的 `docker build` 步骤成功 |
| 真实栈浏览器验收·首轮（构建后的 API + 开发库 campustalk + Vite + 系统 Chrome，虚构学校） | 注册学校→创建班级→「规则与反例」：169 例误放 0、误拒 0；切 181 例误放 12、误拒 0、需补证 0、自动判定覆盖率 100%；点「把核验移到入柜时」后误放 0/误拒 0/需补证 0。页面无 `pageerror`；控制台仅 favicon 404 与登录前 `/auth/me` 401 |
| 真实栈浏览器验收·审查修复后 | 班务 1 分派→接班→提交佐证→核验通过「已完成」；班务 2 核验退回「需补证」→出现「补充佐证并重新提交」→点击后「待核验」→核验通过「已完成」；「班级积分」履职分表单选择成员与关联班务后入账为「待审批」，审核通过变「已入账」，汇总显示个人 1 人；切换到改进分出现「关联提案」下拉、验证分出现「关联试行编号」「验证依据引用」；`pageerror` 为空。截图 `points-fixed.png` |

脱敏截图（虚构学校、随机账号，位于 `docs/assets/relay/`）：
`compare-181.png`（对照视图 181 例）、`compare-why-steps.png`（为何无法判断与新步骤）、`compare-dark.png`（深色模式）、`compare-mobile.png`（390px 窄屏）、`relay-empty.png`、`proposals.png`、`points.png`、`points-fixed.png`（修复后积分表单入账与审核通过）。

## 审查修复记录（PR #20 关闭后重新提交）

PR #20 的静态审查提出 4 项 P1、6 项 P2；已逐项修复并补回归测试，重新提交 PR #21 并已合并至 `main`（`ed7e7a6`）。合并后进一步同步了全部文档（见本节末与 README、SECURITY、api、architecture、design、development、operations 等）。

| 级别 | 问题 | 修复位置与做法 | 回归测试 |
| --- | --- | --- | --- |
| P1 | 向其他班级/学校暴露班级反例 | `service.ts`：`listCounterExamples` 区分公开样例（`classId=null`）与班级记录；带 `classId` 读取先校验班级成员/同校管理员；未带时只返回公开样例。`saveCounterExample` 班级记录需该班教师，公开样例需教师/管理员 | `relay-routes.test.ts`「反例样例：公开与班级记录隔离…」 |
| P1 | 试行成员使用 `ClassMember.id` 却与提案人 `User.id` 比较，未校验成员归属与有效性 | `service.ts`：`createTrial` 校验成员均属本班且 `active` 且未过期（422 `UNKNOWN_MEMBER` / `INACTIVE_MEMBER`），按 `User.id` 排除提案人（409 `PROPOSER_IN_GROUP`），与上轮按 `User.id` 比较（409 `SAME_MEMBERS`）；`proposalTransition(adopted)` 与 `reviewPoints` 同样按 `User.id` 判定两组不同人 | `relay-routes.test.ts` 提案用例 |
| P1 | 已冲正原始 +2 被跳过、−2 被计入，余额变 −2 | `points.ts`：`summaries` 对 `approved` 与 `reversed` 成对计入，原始与追加负值相抵归零；待审/驳回仍不计 | `relay-engine.test.ts`「冲正成对相抵」；路由测试断言个人余额为 0 |
| P1 | 讲评工具只声明 `assignment`，运行时要求 `duration`，说明仍是 15 分钟 | `tools.ts`：抽出共享 `lesson = assignment.extend({duration, focus})`，注册声明与执行解析共用；描述改为 duration 5–120 必填、全量错题 | `lesson.test.ts`：声明 `required` 含 `duration`、无 duration 解析失败、描述不含 15 分钟 |
| P2 | 核验退回 `needs_evidence` 后不能补证 | `service.ts`：`submit_evidence` 允许 `running` 与 `needs_evidence` 的负责人；前端任务卡在 `needs_evidence` 显示「补充佐证并重新提交」 | 路由测试：退回 → 他人提交 403 → 负责人补证 → `needs_verification` → 复核通过 |
| P2 | 保存草稿草率停用当前规则 | `service.ts`：`saveRule` 仅在新版本为 `active` 时把旧 `active` 置为 `superseded`；草稿只新增版本 | 路由测试：草稿后生效规则仍为 v1，激活 v3 后接管 |
| P2 | 时间观测 ISO 字符串与 `window`/`order` 读取 `.at` 不一致 | `rule.ts`：`observe` 统一写 `{ at: ISO }`；新增 `timeOf` 同时兼容对象与裸 ISO；`window`/`order` 统一解析 | `relay-engine.test.ts`：window 通过/失败/需补证、order 正/逆/缺、role_separation |
| P2 | 积分表单未提交任务/提案/规则版本引用 | `Relay.tsx`：按积分类型渲染必填引用（履职→已完成班务下拉；改进→提案下拉；验证→试行编号+依据引用；公共→规则版本+目标引用）并写入请求；个人接收人改为成员下拉。服务端 `settlePoints` 按类型强校验引用，改进业务键含 `proposalId` | 路由测试：缺引用 422、班务未完成 409、改进分结算与审批通过、验证分结算与审批通过 |
| P2 | 同校管理员无成员记录时 `myRole` 缺失/详情被拒 | `service.ts`：`membership`/`role` 对同校 `SCHOOL_ADMIN` 无须成员记录即按班主任，否则校验学校归属、在岗、任期；`listClasses` 始终返回合法 `myRole` 并补齐同校班级 | 路由测试：管理员列出班级 `myRole=HOMEROOM`、读取详情；外校用户看不到也读不到 |
| P2 | 两轮复用占位人名与零起点被合并区间低估收益 | `benefit.ts`：每轮内先按人去重，再跨轮相加（角色负担同理） | `relay-engine.test.ts`：12→8 与 12→7 得净节省 9；同轮重叠仍去重；路由测试收益核算 24/15/9 |

修复后本地结果：API `10` 文件 `96` 测试通过（relay-engine 35、relay-routes 11、lesson 6、既有 44）；Web `13` 测试通过；`pnpm lint`、`pnpm typecheck`、`pnpm build` 通过；`pnpm contract` 无漂移；`SYSTEM_CHROME=1 pnpm e2e` 21 通过；真实栈浏览器验收通过（补证再提交与履职分引用表单）。GitHub Actions：PR #21 修复提交 `b6c13a6` 的 CI run `53194864527` 为 success。

### 说明：已发布的 v0.5.0 标签与 Release

- 既有标签 `v0.5.0` 与 Release `V0.5.0（build26010201）` 指向修复前的 `08792b5`，按「不移动已发布标签」原则保持不动；修复提交位于新的 PR 分支上。
- 是否需要为修复后的提交另发补丁版本（例如 `v0.5.1`）由维护者决定；在合并新 PR 并重新发布前，不应把旧 Release 当作修复后代码的发布证据。

## 恢复入口

- 继续开发：`pnpm install --frozen-lockfile` → 复制 `apps/api/.env.example` → `pnpm generate && pnpm migrate` → `pnpm contract` → `pnpm lint && pnpm typecheck && pnpm test && pnpm build`。
- 回退：功能开关为纯新增字段/表/路由；旧客户端可忽略新字段。删除新表需另行评审，本次迁移可通过回滚应用版本并按发布说明禁用 relay 路由实现降级。

## v0.7.0 · build 27010203

[草稿 PR #25](https://github.com/turtlelnc/CampusTalk/pull/25) 保留原交接代码，补齐教师预览发布、家长绑定与孩子看板、学生复习，以及班级实验场入口。虚构学校的三端浏览器流程、测试和性能证据见[验证记录](../engineering/long-run/TEST_RESULTS.md)。正式发布门禁见[版本说明](RELEASE_v0.7.0.md)。

### 独立审查与复跑（2027-01-02，基线 `dae99af`）

- 审查范围与发现：[PR25_AUDIT](../engineering/reviews/PR25_AUDIT.md)、[PR25_FIXES](../engineering/reviews/PR25_FIXES.md)、[PR25_TEST_RESULTS](../engineering/reviews/PR25_TEST_RESULTS.md)、[PR25_RELEASE_GATES](../engineering/reviews/PR25_RELEASE_GATES.md)。
- 本地复跑：Node 24.22.3 / pnpm 10.34.10 / 隔离 MySQL 8.4.0；API 19 个文件 163 项通过（`RELAY_REQUIRE_WASM=1`），Web 3 个文件 16 项通过，Mock E2E 27 项通过，Express/MySQL E2E 5 项通过；Rust 1.101.0 fmt、双目标 Clippy、3 项单测与离线 Wasm 构建通过；`pnpm audit --audit-level high` 无已知漏洞。
- 运行验证：未限定 cgroup 的 Windows 开发宿主上，60 秒合成容量 40,416 次请求 / 0 失败 / P95 19.95 ms；60 tick soak 交付 480 个有序事件、118 次重连、优雅排空 349 ms、两次重启恢复通过。该结果只描述开发宿主，不代表 1x1、2x2 或 2x4 档位。
- 真实环境缺口保持不变：真实学校监护核验、真实 MSH/MC、付费模型质量与安全验收、目标资源档位、生产恢复流程、读屏真机与真实师生 UAT 均未执行；正式发布仍为 NO-GO。
