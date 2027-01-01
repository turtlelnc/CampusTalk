# CampusTalk V0.5.0（build26010201）状态记录

> 基线：`origin/main` = `4493e38`（v0.3.0 · build 27010102）。功能分支 `feat/campustalk-v0.5.0-relay`。
> 本文件如实记录逐项状态、实现位置、证据与未解决风险；已完成的与未完成的分开列出。

## 执行环境

- 执行代理：DeepSeek Harness（DeepSeek V4-Pro → 后续回合切换为 DeepSeek Flash）单代理，2027-01-02。
- Node.js v26.14.0、pnpm 10.34.10（全局安装）、MySQL 8.4.0 Community Server（便携 zip，经用户确认后安装到 `%LOCALAPPDATA%\mysql84`，服务 127.0.0.1:3306，隔离库 `campustalk` 与 `campustalk_test`）。此前本机实际未检出任何 MySQL/MariaDB 安装。
- 未使用真实学校数据、未接触 OurTeacher 会话或生产库。所有测试数据为虚构。
- 未下载任何新的 npm 依赖；`pnpm install --frozen-lockfile` 仅使用既有锁文件。

## V4 教研

| 需求 | 状态 | 实现位置 | 证据 | 未完成/风险 |
| --- | --- | --- | --- | --- |
| V4-01 统一入口、准确取数 | 部分完成 | 既有 `apps/web/src/Chat.tsx`、`apps/api/src/campus.ts`；首页推荐与自然语言入口沿用 v0.3.0 | 既有 81 个 API 测试通过 | 未新增「按学校/班级/学科/作业选择器」的前端重设计；仍使用既有授权映射与对话方式 |
| V4-02 模型拿到完成任务所需的证据 | 部分完成 | `apps/api/src/tools.ts`：`get_common_mistakes`/`get_assignment_stats` 不再截取前三题，返回全部复核错题；新增 `run_rule_verification`、`list_class_tasks` 等只读/草稿工具 | `tests/gateway.test.ts` 等回归通过 | 未接入 DeepSeek V4-Pro thinking 模式的连续工具轮次；未做上游 MSH/MC 真实联调 |
| V4-03 生成、审批、执行、复盘 | 部分完成 | `apps/api/src/lesson.ts`（`buildLessonPlan` 按时长精确分配、可选题、明确取舍）；`tools.ts` `create_lesson_plan` 接受 `duration`/`focus`；既有审批/草稿/源变更复核逻辑保留 | `tests/lesson.test.ts` 6 例通过 | 复盘提醒、AI 生成新题与原题重练的完整 UI 未做成；前端方案编辑器未扩展 |
| V4-04 事实修订与可观测性 | 沿用既有 | `apps/api/src/space.ts`、`memory.ts`、`intelligence.ts` | 既有 `gateway.test.ts` 中「跨会话更正 70%→82% 后依赖失效」等用例通过 | 本次未新增跨会话 UI 改动 |

## V5 班务与交棒

| 需求 | 状态 | 实现位置 | 证据 | 未完成/风险 |
| --- | --- | --- | --- | --- |
| V5-01 日常工作台 | 大部分完成 | `apps/api/src/relay/service.ts`（班级/成员/任务/事件/动作）、`relay/templates.ts`（7 个模板）、`apps/api/src/http/relay.ts`、`apps/web/src/Relay.tsx` 今日班务 | `tests/relay-routes.test.ts` 任务生命周期与需补证用例通过 | 周期任务仅存储 `recurrence` 字段，尚无后台定时器按重复规则建单；提醒推送未实现；请假替补、轮换仅保留数据字段，没有独立 UI 流程 |
| V5-02 接班人验收工作方法 | 大部分完成 | `service.ts` 提案生命周期（proposed→pending_approval→trial→pending_settlement→adopted/rejected/paused/superseded）、`createTrial`（成员集合与提案人校验）、`handoverCard`（干净上下文）、`completeTrial`（独立性与工时） | 集成测试「提案→审批→试行→两次独立验收→采纳」通过 | 独立性标记由提交者填写，尚无系统级核验「实际成员」与教师介入审计；试行回放（已记录样本）未做 |
| V5-03 受限规则与反例查找 | 完成（引擎） | `relay/rule.ts`（Zod 有限操作集合、三态裁决）、`relay/optimize.ts`（反例对、下一项检查、删除/合并/移动编辑、候选预算）、`relay/cases.ts` | `tests/relay-engine.test.ts` 29 例通过；`/relay/demo` 与 `/relay/verify` 共用引擎 | 「口语班规→结构化规则」的自然语言编译未实现为独立解析器（由模板/模型候选 + 人工编辑构成）；未做压力/规模测试 |
| V5-04 181 个情形 | 完成 | `relay/cases.ts` 生成 181 例；`tests/relay-engine.test.ts` 独立断言 168/12、24/0、12/0、0/0 及 169→181 转折 | 29 例测试全绿；变体 3 套/17 套/自定义编号规模公式验证；第二模板作业收发（重复提交、豁免、名单修订）验证 | 真实手机扫码、真实 MSH 汇总来源未联调，均为虚构场景 |
| V5-05 四类协作积分 | 完成（后端+前端） | `relay/points.ts`（纯逻辑）、`service.ts` `settlePoints`/`reviewPoints`/`appealPoints`/`decideAppeal`、`Relay.tsx` 班级积分页 | 集成测试：幂等同键、审核、申诉、冲正负值追加、个人/小组/公共不重复计入 | 「待解锁」公共奖励目标管理（可解锁活动选项）未做成独立 UI；防刷分规则为确定性检查 + 人工复核，不是全自动裁决 |
| V5-06 团队实际收益 | 完成（纯逻辑+接口） | `relay/benefit.ts`、`service.ts` `benefitFor`、`Relay.tsx` 核算净收益按钮 | 测试 A 净节省 5、测试 B −1、重叠去重、并行计入、零基线禁止百分比、缺基线待补证 | 缺工时按待补证处理（不补零）；一次性改造成本由调用方传入 `oneTime`，前端表单目前只录新/旧流程人分钟 |

## 前端、契约、数据库

- 前端：`apps/web/src/Relay.tsx`（今日班务 / 规则与反例对照 / 改进与交接 / 班级积分）、`relay.css`（语义令牌、深色模式、`prefers-reduced-motion`、44px 触控目标、窄屏 4 列对照格）。`main.tsx` 新增 `#relay`、`#points` 路由与侧栏入口。三语资源同步（简体中文为键，英文与繁体中文补齐）。
- 契约：`packages/contracts/src/index.ts` 新增 relay 规则/场景/任务/提案/试行/积分 schema 与输入注册；`pnpm contract` 重新生成 `packages/contracts/openapi.yaml`（`info.version` 0.5.0，新增 14 条 relay 路径）。
- 数据库：`apps/api/prisma/migrations/20270101192550_relay_v05` 新增 10 张表（ClassRoom、ClassMember、RelayTask、RelayEvent、WorkflowRule、ImprovementProposal、TrialRun、PointLedger、PointAppeal、CounterExample，含唯一键与索引）。已审阅 SQL：纯新增、无破坏性变更。既有迁移未改。
- 版本：根 `package.json` `0.5.0` / `buildNumber` `26010201`；`Trace.tsx` 关于显示、README、docs/campustrace.md 同步。

## 已知未完成 / 局限（如实披露）

1. 未进行真实大模型（MSH/MC/DeepSeek）在线联调；API 测试使用 fixture provider。
2. 未运行 Playwright 浏览器 e2e（含新增界面）——见交付说明中的实际执行结果。
3. 未实现周期任务自动建单、通知提醒、公共奖励解锁目标、语音/附件等新功能。
4. HIG 全文为插件包内中文版；本次为 Web 端转译，未做 Apple 平台认证或真机验收。
5. 对比度数值为按色彩令牌推算，未在真实浏览器用工具测量。
6. `docs/aiy/EVALUATION.md` 中的教研/班务对照实验为方法学说明，没有真实用户样本（未测）。

## 实际执行的验证（2027-01-02 本地）

| 检查 | 结果 |
| --- | --- |
| `pnpm --filter @campustalk/api test` | 10 个测试文件，86 个测试全部通过（含 `relay-engine` 29、`relay-routes` 8、`lesson` 6 与既有 43） |
| `pnpm --filter @campustalk/web test` | 2 个文件，13 个测试通过 |
| `pnpm lint` | 通过（API 23 warnings / 88 infos，0 errors；web 0 problems） |
| `pnpm typecheck` | 通过（api、web） |
| `pnpm build` | API tsc 与 web vite 构建成功 |
| `pnpm contract` | 生成 `packages/contracts/openapi.yaml`，`info.version` = 0.5.0 |
| `SYSTEM_CHROME=1 pnpm e2e` | 21 个 Playwright 用例全部通过（本机已装 Google Chrome）。默认的无头 shell 版本缺失（缓存 chromium-1248 与要求的 headless shell 1260 不一致），属环境问题，非代码失败 |
| 真实栈浏览器验收（构建后的 API + 开发库 campustalk + Vite + 系统 Chrome，虚构学校） | 注册学校→创建班级→「规则与反例」：169 例误放 0、误拒 0；切 181 例误放 12、误拒 0、需补证 0、自动判定覆盖率 100%；点「把核验移到入柜时」后误放 0/误拒 0/需补证 0。页面无 `pageerror`；控制台仅 favicon 404 与登录前 `/auth/me` 401 |

脱敏截图（虚构学校、随机账号，位于 `docs/assets/relay/`）：
`compare-181.png`（对照视图 181 例）、`compare-why-steps.png`（为何无法判断与新步骤）、`compare-dark.png`（深色模式）、`compare-mobile.png`（390px 窄屏）、`relay-empty.png`、`proposals.png`、`points.png`。

未运行：`pnpm audit --audit-level high`、`docker build`（本机无 Docker Desktop，且环境说明不要求下载额外依赖）。以交付说明为准。

## 恢复入口

- 继续开发：`pnpm install --frozen-lockfile` → 复制 `apps/api/.env.example` → `pnpm generate && pnpm migrate` → `pnpm contract` → `pnpm lint && pnpm typecheck && pnpm test && pnpm build`。
- 回退：功能开关为纯新增字段/表/路由；旧客户端可忽略新字段。删除新表需另行评审，本次迁移可通过回滚应用版本并按发布说明禁用 relay 路由实现降级。
