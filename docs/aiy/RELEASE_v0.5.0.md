# v0.5.0（build26010201）版本说明

## 发布状态（请先阅读）

- 标签 `v0.5.0` 与 GitHub Release `V0.5.0（build26010201）` 指向修复前的提交 `08792b5a7e1481089597419ea235d1a3f8ba12059e83aaadab3e6082cd846f21`（原 PR #20）。
- 原 PR #20 已因静态审查关闭；审查提出的 4 项 P1、6 项 P2 已在分支 `feat/campustalk-v0.5.0-relay` 的后续提交中修复（PR #21，已合并为 `ed7e7a6`）。按「不移动已发布标签」原则，`v0.5.0` 标签与 Release 保持不动；**旧 Release 不能作为审查修复后代码的发布证据**。是否需要为修复后的提交另发补丁版本由维护者决定。
- 本说明中的版本号 `0.5.0` / 构建号 `26010201` 对已合并的修复提交与文档同步仍适用；审查修复未新增迁移、未改 OpenAPI 结构。

## 概要

校语 V0.5.0 在 v0.3.0 基础上整合教研（V4）与 CampusRelay 交棒（V5）：受限规则与 181 例反例引擎、三态裁决、提案-试行-采纳状态机、四类协作积分账本、净收益核算，以及前端「班务与交棒」「班级积分」页面和「同一份记录，两种结果」对照视图。

## 从 v0.3.0 升级

1. 拉取本分支或主分支更新后执行 `pnpm install --frozen-lockfile`（无新增依赖）。
2. `pnpm generate`，然后在**备份**后执行 `pnpm migrate`：仅新增迁移 `20270101192550_relay_v05`（10 张新表），不改写既有表与数据。
3. `pnpm contract` 重新生成的 OpenAPI 已提交（`info.version` 0.5.0）。
4. 根清单 `version` = `0.5.0`、`buildNumber` = `26010201`；应用内关于页显示 `v0.5.0 · 26010201`。

## 功能开关与兼容性

- 新增 REST 路由均在 `/api/v1` 下（`/classes*`、`/relay/*`），旧客户端不受影响。
- 新增 Prisma 模型与新表不影响 `Document` 个人空间、会话与既有审批。
- 旧版 v0.3.0 客户端可继续使用原有功能。

## 恢复与降级

- 应用降级：部署 v0.3.0 即可，新表保留不影响旧版本。
- 数据库回滚需另行评审（本次未执行回滚演练）；恢复前置条件：升级前完整备份。

## 已验证环境

- 本地 Windows 11 + Node.js v26.14.0 + pnpm 10.34.10 + MySQL 8.4.0 便携版（127.0.0.1：campustalk / campustalk_test）。
- API 测试使用 fixture provider 与隔离 `campustalk_test`；测试替身不掩盖被测的数据库、HTTP 与 SSE 逻辑。
- 本地实际执行：API 10 文件 96 测试、Web 2 文件 13 测试、`pnpm lint`、`pnpm typecheck`、`pnpm build`、`pnpm contract` 无漂移、`SYSTEM_CHROME=1 pnpm e2e` 21 通过、`pnpm audit --audit-level high` 无已知漏洞、真实栈浏览器验收。
- GitHub Actions `CampusTalk CI`：`08792b5` run `53191781260` success（14 步含 contract 漂移、e2e、audit、docker build）；审查修复后 `b6c13a6` run `53194864527` success；合并提交 `ed7e7a6` run `53196144449` success。

## 未验证环境

- 本地 Windows 未运行 `docker build`（无 Docker Desktop）；同一构建在 CI 的 `docker build` 步骤成功。
- 未做真实 MSH/MC/DeepSeek 在线联调；未做真实用户试用与完整 HIG 人工审计（对比度未用工具实测）。
- 合并后同步的全量文档提交通过仅含文档的后续 PR 合入，其最终 head 与 CI 结论以该 PR 页面为准。

## 审查修复（PR #21）

- P1：反例样例公开/班级隔离与权限校验；试行成员归属/有效性校验并按 `User.id` 排除提案人及判定不同组；冲正原始与追加负值在汇总中相抵；讲评工具声明与执行共用含 `duration` 的 schema。
- P2：`needs_evidence` 可补证再提交（服务端与前端）；草稿规则不替换生效规则；时间观测统一 `{ at: ISO }`；积分表单与服务端按类型要求引用（履职/改进/验证/公共）；同校管理员无成员记录也解析为班主任；收益每轮内去重后跨轮汇总。
- 回归测试：relay-engine 35、relay-routes 11、lesson 6；全量 API 96、Web 13；e2e 21。详见 `STATUS.md`「审查修复记录」。

## 已知限制

见 `docs/aiy/STATUS.md` 与 `ROADMAP.md`：周期任务自动调度、提醒、公共奖励解锁、自然语言班规编译、真实模型联调、将 Relay 新界面纳入 Playwright e2e 套件、真实用户试用等尚未完成。
