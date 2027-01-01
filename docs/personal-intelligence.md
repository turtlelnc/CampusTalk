# Personal Intelligence 验收记录

> 历史验收记录：本文对应 v0.2.x 时期基线 `f2a8599` 的 Personal Intelligence 验收，文中的测试数字、命令与截图是当时的记录，不代表 v0.5.0 的当前状态。v0.5.0 的状态、测试与审查修复见 [aiy/STATUS.md](aiy/STATUS.md) 与 [aiy/EVALUATION.md](aiy/EVALUATION.md)。

基线为 main 的 f2a8599。此分支供评审，尚未达到交接单的全部发布条件。

## 实际发现与设计选择

原来的 create_space 能落库、保留历史并支持人工复核。模型缺少读取已有记录和提交同一行修订的途径。原文中存在某个数字也不足以证明它属于某个学生或指标。MSH 的统计产物无法直接成为可追溯的空间记录。首页建议与实际接入状态脱节，审核还需要逐项切换。

仓库使用 TypeScript 运行循环，没有独立的 Codex.cpp 二进制。新的 PersonalAgent 接管模型轮次、工具预算、权限过滤、选中空间约束与失败处理。模型必须支持当前 provider 的原生工具协议。单次生成遇到 429、502、504 可重试一次，外部写入不随生成重试。证据由服务端建立，见 [架构](architecture.md) 和 [接口](api.md)。沿用 Prisma 存储与审批链，无破坏性迁移。

## 可复现检查

Node 24.22.3、pnpm 10.34.10、MySQL 8.4、系统 Chromium。按[开发说明](development.md)准备本机隔离库 campustalk_test 并应用迁移。以下链接是命令输出。

| 命令 | 本次结果 |
| --- | --- |
| pnpm lint | [通过，72 条信息提示](assets/intelligence/checks/lint.txt) |
| pnpm typecheck | [通过](assets/intelligence/checks/check.txt) |
| pnpm test | [API 38，Web 11，全部通过](assets/intelligence/checks/test.txt)。使用真实 MySQL、HTTP、SSE，模型和上游响应使用测试替身 |
| pnpm build | [通过](assets/intelligence/checks/build.txt)，最大 JS 文件约 374 KiB |
| pnpm contract | [通过](assets/intelligence/checks/contract.txt)，再次生成 OpenAPI 前后 SHA-256 相同 |
| CHROMIUM_PATH=/usr/bin/chromium pnpm e2e | [17 项通过](assets/intelligence/checks/e2e.txt)，真实浏览器连接 Mock 服务 |
| pnpm --filter @campustalk/api exec tsx tests/campus-smoke.ts /tmp/ct-hw /tmp/ct-mc | [本机真实上游沙箱通过](assets/intelligence/checks/smoke.txt) |

沙箱复现时，将 MES-Homework 的 34af5ce6e4a4f468d41a917653f282cc1c15014f 和 MES-MoralScore 的 bba4fd631f5e3cb79ccaf4f6df12760af1dcad7c 分别检出至上述两个路径，在各自项目运行 npm ci --ignore-scripts --omit=dev。只用虚构数据和隔离实例。测试直接调用工具及审批服务，建议文本、操作顺序和确认决定由脚本给出。未接入真实大模型，未在浏览器人工发布。

1. MC 查询概况和学生。MSH 使用两名虚构学生的四周数学数据，查前三周作业和已复核统计，写入 9 条记录。重放新增 0 条。
2. 第四周在原空间追加 3 条。两条已确认的班级正确率相差 50 个百分点。此结果不能推导出某个学生的掌握度变化。
3. 生成重练草稿。确认前无新增作业，确认和重放后共新增一份。回读上游核对 3 道题。本次临时实例回执为 `4a8f7deb-3bbe-4631-8161-b781a2811218`，销毁实例后不可在线查询。

## 浏览器取证

在 5173 和 3001 使用真实应用及独立演示库，注册虚构教师。首页未配置模型。为单独验证审核流程，通过服务端工具准备「张三90分错2题，李四85分错3题，王五78分错5题」的三行测试记录，刷新会话，展开预览，点击分数字段核对原话，然后按行确认三次并撤销一行。截图中的建表结果来自测试准备步骤，未验证真人自然语言首轮成功率。

| 视口 | 改动前 | 改动后 |
| --- | --- | --- |
| 1440 × 900 | [桌面](assets/intelligence/before1440.png) | [桌面](assets/intelligence/final1440.png) |
| 390 × 844 | [手机](assets/intelligence/before390.png) | [手机](assets/intelligence/final390.png) |

[会话内预览](assets/intelligence/inline.png) · [原话证据](assets/intelligence/review.png) · [确认结果](assets/intelligence/approved.png)

## 交接单覆盖范围

| 工作包与验收场景 | 已覆盖和待验收 |
| --- | --- |
| WP1 / E2E-11 | 聊天首页、搜索、消息操作、内联审核、按需加载。未完成双端六状态截图、全键盘检查、反馈与置顶。生成文本仍缓冲后展示 |
| WP2–3 / E2E-01、02 | 学校默认模型授权、未接入提示、按映射过滤工具。仍需管理员配置。缺真实模型首轮计时、全路径名称选择和异常文案验证 |
| WP4–5 / E2E-03–05 | 证据、按行确认和撤销已在浏览器核对。跨会话查询、修订和冲突在服务端测试。未验证真实模型连续纠错、删除和追问 |
| WP6 / E2E-10 | 任务步骤、状态筛选、回执、SSE 重放、断开、取消、失败、过期和幂等有分项覆盖。未做完整网络故障和进程重启演练 |
| WP7 / E2E-06 | 教师、学生和管理员沿用现有授权边界。未新增家长和多身份切换，角色矩阵不完整 |
| WP8 / E2E-07、08 | 未接入通知渠道或课表系统，未做发送及调课验收 |
| WP9 / E2E-12 | 现有注册、邀请、模型密钥隔离等有回归覆盖。未实测外部模型连接，未补齐偏好、模板和 PDF、Excel 报告导出 |
| WP10 / E2E-09 | MSH 和 MC 见沙箱记录。未验证生产账号、完整讲评及所有上游故障恢复路径 |

中文分数匹配仍依赖句式，遇到同名、缺失单位或多学科混写应人工核对。上游同一作业快照变更时会报冲突。撤销授权不会自动擦除历史副本。启用学校共享模型前需明确数据发送范围和费用承担方。
