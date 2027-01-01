# 校语 CampusTalk V0.5.0 解决方案（docs/aiy/SOLUTION.md）

## 一句话问题

让班主任、任课教师、课代表和值日组把一次教研和班务经验交给下一组人，在工作质量不下降时，减少整个团队的重复劳动。核心主张：真正的贡献，是让后来的人做得更好。

## 三个不可妥协的结果与本次实现

1. **每个关键数字都能点开核对来源、口径与时间；更正事实后依赖它的建议与待批操作失效。** 沿用并回归验证 v0.3.0 的 CampusTrace 事实/证据/失效链（`space.ts`、`memory.ts` 的 `compare()` 与 `invalidate()`）。
2. **删掉一个检查步骤，程序举出「记录看起来一样，结果却不同」的具体反例；证据不足时要求补证。** 实现于 `relay/rule.ts`（三态：通过/不通过/需补证）、`relay/optimize.ts`（按观测值分组找 `O(a)=O(b)` 且 `Q(a)≠Q(b)` 的反例对，给出最低负担的下一项检查）、`relay/cases.ts`（181 例独立生成）。前端对照视图在 `apps/web/src/Relay.tsx` 的「规则与反例」页签，全部联动调用同一 `/relay/verify` 引擎。
3. **原提案人退出后，接班组能独立做成；只有质量、独立性、净减负和公平条件都通过，改进分才可入账。** 服务端提案状态机、两次不同成员组的试行守卫（成员须为本班在岗有效成员，按 `User.id` 排除提案人并判定两组不同人）、净收益公式（`relay/benefit.ts`）、积分账本与冲正（`relay/points.ts`、`service.ts`）。

## 教研闭环（V4）

1. 自然语言取数沿 v0.3.0 的授权 MSH/MC 映射；工具返回全部复核错题（不再截前三题）。
2. 讲评方案：`buildLessonPlan(duration, questions)` 按给定分钟数精确分配（导入 2、每题 1–N 分钟、收尾 1），题目按错误人数降序，超出时长放入取舍并给出替代方案；无错题/时长非法抛出明确错误。
3. 发布/批改走既有 `approval.ts`：`operation_hash`、10 分钟有效期、执行前复核源修订；`SOURCE_CHANGED` 重建预览，写入状态不明 `VERIFY_IN_MSH` 不重放。

## 班务与交棒闭环（V5）

```
draft → assigned → running → needs_verification → completed
                         ↘ needs_evidence（可补证后 completed）
任意未完成 → cancelled；assigned/running 可 handover/rotate 回 assigned
提案：proposed → pending_approval → trial → pending_settlement → adopted
                 ↘ rejected；trial ↔ paused；adopted → superseded
积分：pending → approved → reversed（追加负值冲正，原条目保留；汇总对成对流水相抵）
       pending → rejected；approved 可被申诉，教师裁决 upheld/rejected
      结算引用：履职→已完成班务 taskId；改进→提案 proposalId；验证→试行 trialId + 依据引用；公共→规则版本 + 目标引用
```

### 数据来源与口径

- 班务：真实数据库表 `ClassRoom/ClassMember/RelayTask/RelayEvent/WorkflowRule/ImprovementProposal/TrialRun/PointLedger/PointAppeal/CounterExample`。
- 净节省人分钟 = 原流程总人分钟 − 新流程总人分钟 − 一次性改造人分钟；每轮内同一人重叠区间去重、多人并行分别计，再把各轮结果相加（不同轮次复用同一占位人名或零起点不合并区间）；缺工时或原流程基线缺失显示「待补证」，不按零处理；零基线不计算百分比。
- 积分汇总：`approved` 与 `reversed` 成对计入，原始正值与追加负值相抵为 0；待审/驳回不计。
- 反例样例：公开样例（`classId=null`）人人可读、仅教师/管理员可写；班级记录仅本班成员可读、仅该班教师可写。
- 181 例：`1 正常 + 12 全齐多扫 + 132 漏一重一 + 12 外班抵数 + 12 扫完漏入柜 + 12 扫后替换`，13 合格、168 不合格。

## 经济价值与边界

- 教研：把「跨系统核对→讲评→出卷」重复劳动收敛为一次受控流程；18 例不实承诺未被伪造。
- 班务：示例测试 A 显示 24 − 15 − 4 = 5 人分钟净节省；两轮各自从 12 降到 8 与 7 人分钟时得 24 − 15 = 9 人分钟（仅示意公式，不等于 30% 目标已达成）。
- 边界：AI 不自行发分、扣分、裁决争议或改变生效规则；MC 仍只读，不因德育分推断学习能力；学生只见授权任务。

## 真实证据缺口

本轮没有真实用户访谈或试用；H1（跨系统核对难追溯）与 H2（换人依赖口头解释、节省转嫁给班长）仍是待验证假设，采集方案见 `EVALUATION.md`。

## 工程迭代

PR #20 静态审查的 4 项 P1（反例样例跨班泄露、试行成员与提案人 `User.id` 判定、冲正汇总相抵、讲评工具参数声明）与 6 项 P2（补证再提交、草稿规则、时间观测、积分引用表单、管理员 `myRole`、收益按轮汇总）已修复并补齐回归测试，重新提交 PR #21 并合并至 `main`（`ed7e7a6`，详见 `STATUS.md`「审查修复记录」）。
