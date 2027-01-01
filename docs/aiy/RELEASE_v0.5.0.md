# v0.5.0（build26010201）版本说明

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

- 本地 Windows 11 + Node.js v26.14.0 + pnpm 10.34.10 + MySQL 8.4.0（127.0.0.1：campustalk / campustalk_test）。
- API 测试使用 fixture provider 与隔离 `campustalk_test`。

## 未验证环境

- 未在 GitHub Actions 上看到本提交的 CI 结果（以 PR 页面为准）。
- 未做真实 MSH/MC/DeepSeek 在线联调；未做容器构建实测（以交付说明为准）。
- 未做真实浏览器 e2e 与真实用户试用。

## 已知限制

见 `docs/aiy/STATUS.md` 与 `ROADMAP.md`：周期任务自动调度、提醒、公共奖励解锁、自然语言班规编译、真实模型联调、Playwright 新界面 e2e 等尚未完成。
