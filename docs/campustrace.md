# CampusTrace Harness / 校迹明鉴

CampusTalk v0.8.0 · build 27010204

> 本页说明 CampusTrace Harness（记忆、学校分权、连接器、插件）。V0.5.0 新增的 CampusRelay / 交棒（班务、规则与反例、试行、积分、净收益）及其权限与校验见 [docs/aiy/STATUS.md](aiy/STATUS.md) 与 [docs/aiy/SECURITY.md](aiy/SECURITY.md)；`create_lesson_plan` 现需显式 `duration`（5–120 分钟）。

## 第一次使用

在新会话或设置打开「新手引导」。进入 DeepSeek 控制台生成 API Key，在「模型提供商」选择 DeepSeek，核对账号支持的模型 ID，保存并测试。不要将密钥发给助手。自定义服务需要兼容 OpenAI 接口。部署者先设置 CT_MODEL_URLS 并重启 API，再从地址列表选择服务。接入前确认学校允许向该服务传输教学数据。

## 教师记忆

在「设置 → 记忆」开启跨会话记忆，发送“记住：讲解错题先给提示”。也可直接添加、编辑和删除偏好。每条最多 400 字，最多保存 40 条，最近 20 条会发给所选模型。关闭后保留已有偏好，删除偏好不会删除原聊天。请勿保存学生隐私或凭证。

「允许 AI 检索近期对话原文」独立控制历史查找。启用后，模型可搜索同校本人近期会话中的用户消息，每次最多返回 5 条。学生不能开启这两项功能。每个任务可设置 1 至 16 次工具调用上限。

## 学校管理

注册学校的账号是本校超级管理员。通过原有学校入口邀请教师、导入名单、配置校园服务和共享模型。在「设置 → 学校管理」按本校教师用户名分配权限，清空授权即可撤权。

- 学校资料允许改校名。
- 成员管理允许停用和恢复普通教师账号。停用会注销现有会话。受委派者不能转授权或操作其他管理员。
- 连接器允许配置、断开和读取本校连接，持有人可接触对应服务账号可读的数据。

例如授权后可对助手说“把学校名称改为海棠实验学校”。在「插件 → 连接器」核对并确认或拒绝提案。若授权或配置已变更，请重新提交。密钥仅在专用表单输入。

## 连接器

每校每种类型可保存一个连接。使用最小权限的 Access Token，过期后手动更新。在「插件 → 连接器」预览结果后再通过助手查询。助手读取的数据会进入模型上下文。连接器仅提供以下读取能力。

| 类型 | 读取内容 |
| --- | --- |
| 飞书 | 云空间文件列表，最多 20 项 |
| 钉钉 | 当前用户资料 |
| Notion | 已共享内容的搜索结果，最多 10 项 |
| REST、CSV、iCalendar | 对已批准的完整 HTTPS 地址发起 GET |
| GraphQL | 固定查询 `query CampusTalk { campusSummary }` |

部署时为 CT_CONNECTOR_URLS 填写允许的完整地址，多个地址以英文逗号分隔，勿将凭证放入 URL。响应限制 512 KiB，返回前 12000 字符。没有 OAuth 自动续期、第三方写入或任意查询。MSH 和 MC 继续使用各自的身份绑定和审批。

## 插件

**核心至简，扩展无限。**
Minimal Core. Limitless Extensions.

在「插件 → 发现」选择索引源，或直接导入 plugin.json。启用后在新会话点击插件，检查草稿再发送。支持编辑、关闭和移除。不会执行仓库中的脚本。

默认索引为 [CampusTalk-Plugin](https://github.com/turtlelnc/CampusTalk-Plugin)。提交插件时创建与插件同名的文件夹，放入源码及 plugin.json，例如 lesson/plugin.json

```json
{"name":"lesson","prompt":"请根据我接下来提供的课堂记录整理一份复习提纲。"}
```

在 README.md 末尾添加插件说明，在根目录 list.md 新增一行 lesson，然后提交 PR 供维护者和 Codex 审查。索引最多 48 项，名称只含字母、数字、下划线或连字符。首次使用需先在源仓库提交 list.md。也可添加公开 GitHub 仓库，或由部署者在 CT_INDEX_URLS 批准 HTTPS JSON 地址，内容为上述对象的数组。安装前检查来源和提示词。

## 组织效率工具

通过 list_classes 定位班级。list_improvement_opportunities、compare_workflow_costs、get_economic_evidence 和 summarize_verified_benefits 共用 economy:read 与服务端成员校验，支持按提案、周期和排序限制。每次最多返回六项机会或五份提案摘要。岗位变化、规则核验、证据版本与阻断码可解释，不向模型送成员明细、试行笔记或实验反馈。工具预算沿用运行时，审计记录调用和范围。propose_relay_improvement 只建立待审核提案，不能签认工时、采纳或决定积分。
