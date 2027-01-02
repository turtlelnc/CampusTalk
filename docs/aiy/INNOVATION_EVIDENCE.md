# 班级协作的验证记录

v0.8.0 候选版见[组织效率演示、实验和评分映射](CAMPUS_ECONOMY.md)与[验证及发布边界](RELEASE_v0.8.0.md)。以下保留此前记录。

## 目标与证据边界

交接单只记扫码时的记录，无法证明最终归还的是同一套物品。「交棒」让教师先看反例，再决定是否更改核验步骤。普通台账、人工抽查和直接改动班规是比较基线。此处没有对市面产品的排他性主张。

打开班务与交棒，选择规则与反例，切换 169 例与 181 例，再比较入柜时核验。也可运行 `pnpm --filter @campustalk/api exec vitest run tests/relay-engine.test.ts`。样本真值来自虚构的最终物品清单。结构化裁决只接收规则允许观察的值。仅当记录不足时返回需补证。自定义样本的真值由提交者声明，不能用于事实认定。

- 从 v0.5.1 开始，提案保存提交时的目标集，试行和采纳时重用。核验界面同时显示候选搜索的覆盖范围。技术结果见[验证记录](../engineering/long-run/TEST_RESULTS.md)。
- 真实用户反馈尚未收集。不得把技术测试解释成教学效果、节省的人时或学生行为预测。教师仍需确认班规、核查证据和裁决申诉。
- Codex 辅助实现、撰写测试及复审。涉及模型的自动化测试使用本地替身。模型建议必须经过服务器授权和人工审批。相关历史披露见[披露](DISCLOSURE.md)。

## v0.6.0 · observable collaboration

[Two-group trial](../../apps/web/live/trials.spec.ts) records an independent review and two measured inputs through Chromium, the API and MySQL. The fixture changes 14 to 10 person-minutes twice. Reopening the page confirms adoption. This checks whether synthetic inputs reach the human decision and audit trail. It cannot measure actual learning or efficiency. [Duty regression](../../apps/web/live/duties.spec.ts) checks the alternative path through missing evidence and a reversed points award.

## v0.7.0 · reproducible technical scenarios

| Scenario | Reproduce | Observed output and comparison |
| --- | --- | --- |
| A · One source, role-specific feedback | `pnpm e2e:live --grep "teacher previews"` | One preview and confirmed publication produces a private teacher note, the student's question and next step, and a linked parent's support suggestion. The API suite submits the same request twice and checks one delivery and one publication audit event. The same-session parent request after revocation returns 403. A manual baseline would require separate recipient-specific messages. That baseline's time and error rate have not been measured. |
| B · Mistake to review | Same browser scenario, plus `pnpm --filter @campustalk/api exec vitest run tests/learning.test.ts` | Student requests a hint, retries the original equation, records reasoning, solves a different equation and gets a scheduled review. The fixture yields a two-day interval after a hint. The state-machine test checks that early review is rejected and verification requires the later check. Compare this with just reporting a corrected answer, which provides no separate transfer or spaced-review evidence. No learning outcome or user preference was measured. |
| C · Rule change, evidence and trial | `pnpm e2e:live --grep "teacher validates|independent"`, plus `pnpm --filter @campustalk/api exec vitest run tests/twin-routes.test.ts tests/twin-engine.test.ts` | In the browser, switching from scan and count to per-item verification reduces misplaced-item accepts from 12 to 0 over 181 fictional cases. The selected plan takes 28 person-minutes on both rules, with one person-minute of simulated setup cost. The browser reaches the proposed change. API tests cover approval, two distinct trials, adoption, history and rollback. The synthetic trial results do not measure real workload savings. |

The learning scenario is independent of a model key. The AI review button prepares an editable topic-only draft, and tool regression tests cover student-only progress. Test fixtures establish authorization and deterministic behavior. Classroom research, actual reductions in teacher rework, live provider latency and live MSH/MC follow-up are outstanding.
