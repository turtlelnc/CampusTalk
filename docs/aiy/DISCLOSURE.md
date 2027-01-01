# 披露与贡献（docs/aiy/DISCLOSURE.md）

## 开发 AI 与产品 AI 分列

- 开发 AI：DeepSeek Harness 中的 DeepSeek V4-Pro（前半段）与 DeepSeek Flash（后半段）单代理执行；无其他开发 AI 参与。
- 产品内 AI：CampusTrace Harness 保持多提供商与能力探测；本轮未接入新的模型提供商、未读取开发宿主凭据、未强锁单一模型。应用内模型调用在本地测试中由 fixture provider 模拟，未做真实在线调用。

## 外部资源与许可证

- 仅使用仓库 `pnpm-lock.yaml` 已有依赖；未新增 npm 依赖。
- 未复制 MSH / MC / CampusTalk-Plugin 仓库代码；未打包任何 Apple 受版权保护的资源。
- 字体：沿用系统字体栈。图标：既有 `lucide-react` 依赖中的 Handshake / Award。样式与文案为本仓库原创。
- 本机安装的 MySQL 8.4.0 使用 Oracle MySQL 官网社区版二进制（GPL v2），仅用于本地测试，不随仓库分发。

## 原项目复用

- 复用 v0.3.0 的 `Document` 聚合、`TaskEvent`、`Audit`、权限模型、模型网关、CampusTrace 记忆与空间事实修订、三语资源（简体中文为键）。
- 未删除或弱化既有测试；未改动历史迁移。

## 团队真实贡献

- 本次提交由单 AI 代理在用户授权的会话中完成；**团队各成员的真实贡献需由团队补充**，本文件不代填。
- 用户提供的任务书（prompt.md）与历史开发记录属于团队资料；未提交 `prompt.md` 到远端的任何新增副本（它位于主工作区未跟踪）。

## 模拟与未完成项

- 模拟：API 测试中的上游学校（MSH/MC）与模型提供者为本地 fixture；班务/规则/积分为真实数据库与真实服务逻辑。
- 未完成：周期任务自动建单、通知提醒、公共奖励解锁、自然语言班规编译、真实模型与上游联调、Playwright 新界面 e2e、真实用户试用。详见 `STATUS.md`。
- 历史开发过程中使用过 **Codex (GPT6.3-Astra)**（见 `SECURITY.md`），本轮为 DeepSeek 系模型；两者均如实披露。
