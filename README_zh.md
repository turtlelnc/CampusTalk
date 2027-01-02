# CampusTalk · 校语

**CampusEconomy 组织效率**帮助教师判断改进是否真正省时，是否把工作转给了学生。在**班务与交棒 → 组织效率**比较虚构教具交接方案，实际试行只用经授权的观测。参阅[演示和依据](docs/aiy/CAMPUS_ECONOMY.md)与[候选版说明](docs/aiy/RELEASE_v0.8.0.md)。本版待维护者审查，未获真实学校部署批准。

[English](README.md) | 简体中文

**v0.8.0 · build 27010204** · 在 **CampusRelay / 交棒** 中分配班务、退回待补证据或复核申诉。教师可直接管理成员、审核提案、比较两组试行结果，无需配置模型密钥。[浏览器集成测试](docs/development.md#browser-integration)使用虚构学校。[CampusTrace Harness / 校迹明鉴](docs/campustrace.md) 负责 AI 辅助任务。

**工程记录** · [版本变更](docs/engineering/long-run/CHANGELOG.md) · [验证结果](docs/engineering/long-run/TEST_RESULTS.md) · [创新证据](docs/aiy/INNOVATION_EVIDENCE.md) · [发布历史](https://github.com/turtlelnc/CampusTalk/releases)

班级写入按班串行处理并保留审计记录。学生可查看本人负责的班务、个人与班级公共积分及本人申诉。服务重启后，状态不明确的外部写入需要人工核实。[v0.5.0 历史](docs/aiy/RELEASE_v0.5.0.md)说明了原始标签与 #21 合并修复之间的差异。

校语是面向教师、学生和学校管理员的校园工作台。以数学复习为例，教师可以查看作业正确率的变化，点开一条复习建议核对依据，再决定是否把它加入学习计划。

![校语的数学复习跟踪页面，左侧是作业正确率趋势，右侧有三条待确认记录。图中均为虚构数据。](docs/assets/space.png)

## 语言设置

在登录页的语言菜单或侧栏「设置」中选择 **简体中文**、**繁體中文** 或 **English**。输入消息时可以直接切换，草稿会保留。浏览器允许本地存储时会记住选择，同一浏览器中的不同账号共用该偏好。

选择「跟随系统」时，校语按浏览器的语言列表顺序选取首个支持的语言。英语各地区版本都使用英文。中文优先匹配文字标记，`Hant` 使用繁体，`Hans` 使用简体。未指定文字时，台湾、香港、澳门地区使用繁体，其他中文地区使用简体。没有匹配项时默认使用简体中文。

日期、语音输入和朗读跟随所选语言，语音支持取决于浏览器。新发起的 AI 请求会要求模型按所选语言回答，也可以在消息中指定其他语言，实际回复取决于模型。历史消息、证据原文、学校数据及嵌入的 MSH 和 MC 页面保留原内容。Excel 批量注册教师仍需使用「账号」「姓名」作为表头。

## 体验示例

准备 Node.js 24 和 pnpm 10.34.10，在终端运行以下命令。

```sh
git clone https://github.com/turtlelnc/CampusTalk.git
cd CampusTalk
pnpm install --frozen-lockfile
pnpm dev:mock --host 127.0.0.1 --port 5173 --strictPort
```

打开[数学复习跟踪](http://127.0.0.1:5173/#spaces)，在「待确认」里选择第一条建议，查看它的来源。示例只在内存中使用虚构数据，无需账号、数据库或模型密钥。请勿输入真实资料。

## 使用自己的数据库

校语仍处于早期开发阶段。接入模型或处理学校数据前，请先阅读[安全指南](SECURITY_zh.md)。如果示例还在运行，请先停止它。

1. 创建独立的 MySQL 8.4 数据库。将[配置示例](apps/api/.env.example)复制到 `apps/api/.env`，填写 `DATABASE_URL`。独立生成两组 32 字节的随机数，各自编码为 64 位十六进制字符串，分别用于 `APP_SECRET` 和 `ENCRYPTION_KEY`。保留 `FRONTEND_ORIGIN=http://127.0.0.1:5173`。
2. 在仓库根目录依次运行 `pnpm generate`、`pnpm migrate` 和 `pnpm dev`。打开 [API 健康检查](http://127.0.0.1:3001/api/v1/health)，确认 `data.status` 为 `ok`。
3. 在另一个终端回到仓库根目录，启动 Web 应用。

```sh
GATEWAY=http://127.0.0.1:3001 pnpm dev:web --host 127.0.0.1 --port 5173 --strictPort
```

打开[校语](http://127.0.0.1:5173)，注册学校或教师账号。系统没有默认账号和密码。PowerShell 命令、建库和测试步骤见[开发指南](docs/development.md)。

## 接入学校

- **会话与任务**　使用学校助手，或在「设置 → 模型提供商」中配置个人模型，通过任务中心查看进度、回答澄清问题并审核操作。
- **信息空间**　用表格和图表整理记录，查看来源、更正条目，区分事实、推断和计划。
- **可选集成**　教师经授权可通过 [MES-Homework](https://github.com/turtlelnc/MES-Homework)（MSH）生成练习草稿，确认后提交作业批改。[MES-MoralScore](https://github.com/turtlelnc/MES-MoralScore)（MC）工具提供只读查询，可用于起草报告。两个系统分别授权。
- **班务与交棒（CampusRelay）**　打开「班务与交棒」（`#relay`）：七个班务模板；分派 → 接班 → 提交佐证 → 核验通过或退回需补证（负责人可「补充佐证并重新提交」），以及交接与轮换。「规则与反例」页签展示同一份扫码记录与两种入柜结果（扫码时 A07 正确、入柜变为 B01），可查看为何无法判断、把核验移到入柜时、重跑测试、查看新旧步骤；「改进与交接」走提案 → 两轮不同成员组试行 → 采纳；「班级积分」为四类账本，按类型要求对应引用（已完成班务、提案、试行+依据、规则版本+目标），冲正采用追加负值并在汇总中与原始流水相抵。班主任/管理员无需成员记录也按班主任解析，学生只接触获授权任务；反例样例区分公开样例与班级记录（跨班、跨校不可读写）。
- **可核对记录**　版本、审查修复与测试数字均记录在 [docs/aiy/STATUS.md](docs/aiy/STATUS.md)，脱敏截图在 [docs/assets/relay](docs/assets/relay/)。

- **学习反馈。** 在 `#learning` 预览并发布三方反馈。学生仅处理自己的重做和复习事项。经校方核验并绑定的家长可查看孩子进展、教师通知与事实来源。[v0.7.0 版本说明](docs/aiy/RELEASE_v0.7.0.md)
- **班级实验场。** 在**班务与交棒 → 班级实验场**中对照虚构任务的负担和反例，经核验后提交规则改进提案。

![CampusRelay 对照视图：同一份扫码记录与两种入柜结果，高亮 A07 在入柜时变为 B01。图中为虚构数据。](docs/assets/relay/compare-181.png)

## 开发与维护

[系统架构](docs/architecture.md) · [接口指南](docs/api.md) ·
[OpenAPI](packages/contracts/openapi.yaml) · [运维手册](docs/operations.md) ·
[界面设计](docs/design.md) · [版本发布](https://github.com/turtlelnc/CampusTalk/releases)

工作区结构、检查命令和发布流程见[开发指南](docs/development.md)。如遇安全问题，请[私下报告](SECURITY_zh.md#报告安全问题)。

## 2026.12.27 V0.1.0 最初版本的路演

**点击下面图片跳转到Bilibili观看：[【AIY Hack League 校园站 中山梅沙专场】Group11-智行学社（turtlelnc）路演 —— 校语CampusTalk](https://www.bilibili.com/video/BV1azmTz1EGi/?share_source=copy_web&vd_source=7a9ee96010d99abe8833f201ac74f8c1)**

[![【AIY Hack League 校园站 中山梅沙专场】Group11-智行学社（turtlelnc）路演 —— 校语CampusTalk](https://i1.hdslb.com/bfs/archive/7741350d8bef0ba5061e6a8ee844bb709ca042e2.jpg@472w_264h_1c_!web-dynamic.webp)](https://www.bilibili.com/video/BV1azmTz1EGi)

## 许可证

[MIT](LICENSE)
