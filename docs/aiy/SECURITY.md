# CampusTalk V0.5.0 安全与权限（docs/aiy/SECURITY.md）

## 权限矩阵（CampusRelay）

| 身份（角色） | 班级管理 | 班务任务 | 改进提案 | 试行/验收 | 积分 | 申诉 |
| --- | --- | --- | --- | --- | --- | --- |
| 班主任 HOMEROOM / 任课教师 SUBJECT_TEACHER（含 SCHOOL_ADMIN 自动视作 HOMEROOM） | 建班、加成员、改角色/停用 | 建任务、分派、重派、轮换、核验通过/需补证、取消、重派 | 提交、进入审批、批准试行、提交结算、采纳、暂停/恢复/驳回 | 建试行、完成试行（含独立性标记） | 登记待审、审核通过/驳回、申诉裁决 | 裁决（成立→追加冲正；驳回） |
| 课代表 REP / 值日班长 MONITOR / 学生 MEMBER | 只读成员列表 | 仅本人被分派任务：接班、提交佐证、求助、报告问题、交接 | 可提议、提交审批（不能自行进入试行或采纳） | 作为组成员参与 | 不可登记/审核 | 可对被审核通过的入账条目申诉 |
| 其他 | 非班级成员访问 `/classes/{id}` 及子资源返回 403 | | | | | |

实现位置：`apps/api/src/relay/service.ts` 的 `role()` / `taskAction()` 允许表 / `proposalTransition()` / `reviewPoints()` / `decideAppeal()`。所有路由在 `apps/api/src/http/relay.ts` 经统一会话与 CSRF 中间件（`app.ts`）。

- 审批与状态机顺序：进入 `trial`、`pending_settlement`、`adopted` 先校验教师身份，再校验合法性，避免向未授权者泄露状态机。
- 采纳守卫（`adopted`）：至少两次 `completed` 试行、两个不同 `groupLabel`、两组 `memberIds` 排序后不完全相同。
- `createTrial`：成员集合与上一轮相比不得完全相同；成员不得包含提案人。
- 改进分 `reviewPoints(approve)`：再次查询已完成试行并执行 `settlementChecks`（自提自验 → `SELF_VERIFICATION`；不足两次 → `INSUFFICIENT_TRIALS`）。
- 积分业务键含班级作用域：`scope|kind|recipientType|recipientId|...`，唯一索引保证同一贡献只结算一次；重复请求返回原条目。
- 冲正：仅 `decideAppeal(upheld)` 追加负值条目（`reversingOf` 指向原条目）并将原条目标记 `reversed` / `reversedBy`；原条目从不删除或改写数值。
- 模型与提案不改变生效规则：提案状态机与 `proposalTransition('trial' | 'adopted')` 的学位与安全校验（`metrics(candidate).misplace === 0`）在服务端执行；`propose_relay_improvement` 工具只创建 `proposed` 提案。

## 数据边界与隐私

- 班务与积分数据为新表，与 `Document` 个人空间隔离；个人文档、教师记忆、学生历史沿用 v0.3.0 边界（`owner` 作用域）。
- 学生（STUDENT）仍为最小权限（`tasks:create`、`tasks:read:own`、`reports:read`），不能开启记忆或历史检索。
- 教具/收交任务载荷仅含匿名物品编号与工时，不含学情、原始作业或教师私聊。
- 日志与错误：不记录密钥、不向客户端泄漏上游错误正文；`campus.ts` 保持既有边界。
- 保留期限与删除：本轮未新增自动到期清理任务；「删除会话为逻辑删除」的既有约定不变。

## 迁移与回滚

- 迁移 `20270101192550_relay_v05` 仅新增表与外键，无 `DROP`/`ALTER` 既有表、无数据改写。
- 兼容窗口：旧客户端忽略新增路由与字段；旧数据行不需要回填。
- 降级：回滚应用版本即可（新表保留不影响旧版本）；若要撤销迁移，需另行评审并在离线副本演练后再执行。
- 升级前请备份数据库与 `ENCRYPTION_KEY`；本次未修改加密/会话逻辑。

## 未成年人信息与合规

- 仅使用虚构数据测试；未采集人脸、位置、私人对话或持续监控。
- 积分不推断学生品德、不自动惩罚、不与德育分（MC 只读）互相累计。
- 防刷分：模型只提出假设/线索，确定性规则拦截，其余交人工复核，不让模型定罪。

## 已知安全局限

- 独立验收的「实际成员/教师介入/额外催办」标记由提交者填写，尚无第三方审计证据链。
- 单一 API 实例假设不变（进程内取消与限流）；relay 使用数据库行锁与事务保证并发一致性。
- 未做真实渗透测试或独立安全审计。
