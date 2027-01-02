# CampusTalk 安全与权限

v0.8.0 候选版见[组织效率演示、实验和评分映射](CAMPUS_ECONOMY.md)与[验证及发布边界](RELEASE_v0.8.0.md)。以下保留此前记录。

## 权限矩阵（CampusRelay）

| 身份（角色） | 班级管理 | 班务任务 | 改进提案 | 试行/验收 | 积分 | 申诉 | 反例样例（公开 / 班级） |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 班主任 HOMEROOM / 任课教师 SUBJECT_TEACHER（含同校 SCHOOL_ADMIN，自动视作 HOMEROOM，无需成员记录） | 建班、加成员、改角色/停用 | 建任务、分派、重派、轮换、核验通过/需补证、取消 | 提交、进入审批、批准试行、提交结算、采纳、暂停/恢复/驳回 | 建试行、完成试行（含独立性标记） | 登记待审（须提交类型对应引用）、审核通过/驳回、申诉裁决 | 裁决（成立→追加冲正；驳回） | 可创建本班反例（须该班教师）与公开样例（须教师/管理员）；读取公开样例 + 本班记录 |
| 课代表 REP / 值日班长 MONITOR / 学生 MEMBER | 只读成员列表 | 仅本人被分派任务：接班、提交佐证、求助、报告问题、交接；核验退回「需补证」后仅负责人可补充佐证并重新提交核验 | 可提议并提交自己的提案，后续状态转换由教师决定 | 作为本班在岗有效成员参与；提案人不得进入自己的试行组 | 不可登记/审核 | 仅能对本人的、或班级公共的已入账原始条目申诉，申诉人不可裁决 | 不可写；带 `classId` 可读本班记录与公开样例，不带时仅公开样例 |
| 其他（外校用户、非班级成员） | `/classes/{id}` 及子资源返回 403；`GET /classes` 不返回外校班级 | | | | | | 不带 `classId` 仅返回公开样例；带外班 `classId` 返回 403 |

实现位置：`apps/api/src/relay/service.ts` 的 `membership()` / `role()` / `taskAction()` 允许表 / `proposalTransition()` / `reviewPoints()` / `decideAppeal()` / `saveCounterExample()` / `listCounterExamples()`。所有路由在 `apps/api/src/http/relay.ts` 经统一会话与 CSRF 中间件（`app.ts`）。

- 身份解析（审查修复）：`membership()` 先校验班级存在且 `ClassRoom.schoolId === user.schoolId`；存在 `ClassMember` 记录时校验 `active` 且未超过 `untilAt`（过期返回 403 `TERM_EXPIRED`）；同校 `SCHOOL_ADMIN` 缺少成员记录时合成身份（`id` 为空，不可被分派任务）并按 `HOMEROOM` 处理。`listClasses` 对同校管理员补齐无成员记录的班级并始终返回合法 `myRole`。
- 审批与状态机顺序：进入 `trial`、`pending_settlement`、`adopted` 先校验教师身份，再校验合法性，避免向未授权者泄露状态机。
- 采纳守卫（`adopted`）：至少两次 `completed` 试行、两个不同 `groupLabel`、两组 `memberIds` 解析为 `User.id` 后不完全相同。
- `createTrial`（审查修复）：`memberIds` 为 `ClassMember.id`，必须全部属于该班（否则 422 `UNKNOWN_MEMBER`）、成员 `active` 且未过期（422 `INACTIVE_MEMBER`）；按 `User.id` 排除提案人 `proposal.createdBy`（409 `PROPOSER_IN_GROUP`）；与上一轮按 `User.id` 集合比较，换组名不换人返回 409 `SAME_MEMBERS`。
- 反例样例（审查修复）：`CounterExample.classId` 为空是公开样例，非空是班级记录。`listCounterExamples` 带 `classId` 时先执行 `role()` 校验班级成员/同校管理员并返回公开样例 + 该班记录；不带时只返回公开样例。`saveCounterExample` 写班级记录须为该班教师，写公开样例须为教师或管理员（`SYSTEM_ADMIN` 亦允许），否则 403。
- 班务补证（审查修复）：`submit_evidence` 允许 `running` 与 `needs_evidence` 两种状态下的当前负责人；退回后由负责人补交佐证回到 `needs_verification`，再由教师核验。
- 规则草稿（审查修复）：`saveRule` 仅在新版本为 `active` 时停用旧的 `active` 版本；`draft` 只新增版本，不改变生效规则也不回退默认规则。
- 模型与提案不改变生效规则：提案状态机与 `proposalTransition('trial' | 'adopted')` 的教师身份与安全校验（`metrics(candidate).misplace === 0`）在服务端执行；`propose_relay_improvement` 工具只创建 `proposed` 提案。
- 积分类型与引用（审查修复）：`settlePoints` 按类型强制校验引用——履职分需本班已完成班务（422 `TASK_REFERENCE_REQUIRED`/`TASK_NOT_FOUND`，未完成 409 `TASK_NOT_COMPLETED`）；改进分需本班提案（422 `PROPOSAL_REFERENCE_REQUIRED`/`PROPOSAL_NOT_FOUND`，`ruleVersion` 缺省取提案 id）；验证分需本班试行 id 与依据引用（422 `VERIFICATION_REFERENCE_REQUIRED`/`TRIAL_NOT_FOUND`）；公共积分需规则版本与目标引用（422 `PUBLIC_REFERENCE_REQUIRED`）。改进分业务键包含 `proposalId`。
- 改进分 `reviewPoints(approve)`：本人必须为教师；按 `entry.proposalId` 查本班提案（缺失 422 `PROPOSAL_REQUIRED`），再次查询已完成试行并按 `User.id` 校验两组不同人（409 `INSUFFICIENT_TRIALS`），再执行 `settlementChecks`（自提自验 → `SELF_VERIFICATION`；提案人取 `proposal.createdBy`）。
- 积分业务键含班级作用域：`scope|kind|recipientType|recipientId|...`（履职含 `taskId`；改进含 `proposalId`、`ruleVersion`；验证含 `trialId`、`eventRef`；公共含 `ruleVersion`、`eventRef`），唯一索引保证同一贡献只结算一次；重复请求返回原条目。
- 冲正与汇总（审查修复）：仅 `decideAppeal(upheld)` 追加负值条目（`reversingOf` 指向原条目）并将原条目标记 `reversed` / `reversedBy`；原条目从不删除或改写数值。`summaries` 对 `approved` 与 `reversed` 成对计入，原始正值与追加负值相抵，余额归零而非负数；`pending`/`rejected` 不计入。

## 数据边界与隐私

- 班务与积分数据为新表，与 `Document` 个人空间隔离；个人文档、教师记忆、学生历史沿用 v0.3.0 边界（`owner` 作用域）。
- 反例样例的 `spec` 仅含匿名物品/场景标识与真值；班级记录不外泄给非成员。
- 试行记录保存成员 `ClassMember.id` 数组与工时/独立性标记；工时按轮存储，不把不同轮次合并。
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

## v0.6.0

同一实施者分别检查功能和安全边界。分页校验调用者、记录种类和父级。停用成员后重载无法再访问班级。核验意见会展示给相应任务的授权用户，勿填写仅供教师阅读的内容。浏览器集成测试限定本机测试库，不清理共享记录。未进行真实学校测试或独立审计。
