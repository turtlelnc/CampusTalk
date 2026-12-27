# CampusTalk Web

从本目录运行，使用 Node.js 24 LTS 和 pnpm 10.34.10。生产构建输出到 dist，静态文件和 Gateway 应由同一 HTTPS 域名提供。生产没有本地数据回退。

```sh
pnpm install --frozen-lockfile
GATEWAY=http://127.0.0.1:3001 pnpm dev
pnpm typecheck
pnpm lint
pnpm test
pnpm build
pnpm exec playwright install chromium
pnpm e2e
```

GATEWAY 仅供 Vite 开发代理使用，填可信 Gateway 根地址。若已有 Chrome，可省略 Chromium 下载，改用 SYSTEM_CHROME=1 pnpm e2e。代理环境将 localhost,127.0.0.1 加入 NO_PROXY 和 no_proxy。

## 联调边界

API-Documentation.md v0.1.0 是草案。当前 Gateway 的接口见根目录 contracts/openapi.yaml。学校和教师可在登录页注册，管理员在校园集成中创建教师账号和签发单次邀请码，教师登录后在该页绑定学校。

- 同源 /api/v1，HttpOnly Session Cookie。登录暂发 username 与 password，auth/me 返回 id 和 name。JSON 写请求附带 X-Requested-With，若宿主页提供 csrf-token meta 则附带 X-CSRF-Token。上线前 Gateway 必须校验来源、CSRF、凭据、学校和班级权限，限制跨域访问，配置 Secure 和 SameSite。不要把凭据配置到前端环境变量。禁用 SSE 缓冲和身份相关响应的共享缓存。
- 所有列表使用 items 和 next_cursor。空间、模型与集成使用 id 和 name，模型可返回 reasoning_efforts，集成返回 status。会话使用 id、title 和 revision，消息使用 id、role 和 content。澄清提交 answer。写操作返回对象，视图动作可返回 task_id。任务快照包含 id、status，可附 session_id、last_seq、clarification、result 和 error。建议冻结 410 快照游标语义与待审批列表，避免丢失事件。审批提交后以服务端结果为准。
- 视图列表与详情使用完整 View。records 和视图 data 使用 {id, values, facts?}，values 按 field_id 索引，facts 为含证据的事实版本，历史版本由服务端提供。pending 直接列出 Fact。字段 ID 应在空间内唯一。枚举 options 使用字符串数组，reference 使用不透明 ID，datetime 编辑按 UTC。表单读取首行或空记录。chart_type 为 line、bar 或 pie，前两列是标签和值，unit 表示单位。metric 读取首行首列。表格列可带 unit。网关应明确聚合范围、提供依据并排除待确认值。前端不自行推断确定性或生成业务数据。
- 渲染入口在 src/Views.tsx。仅使用本地 Map 注册的组件，Markdown 禁止原始 HTML、外链和图片。更新事件会刷新当前资源。写入遇到 409 时重新取数，禁止自动重放写请求。网络中断且外部操作结果未知时，先核查任务及业务系统结果。可靠幂等、审批参数绑定、历史持久化及审计由后端负责。
- 当前主动读取所有分页并为活动任务分别订阅 SSE。大规模历史应再加按需分页和订阅上限。附件上传、个人模型和校园工作台集成已经实现，定时任务调度和跨副本任务租约仍待建设。

## 测试隔离

Playwright 自动启动独立 Vite 测试进程。pnpm dev:mock 仅用于本地开发，使用内存中的虚构数据，无真实鉴权、模型或持久化，不应对外开放。不要提交真实账号或学生数据。mock/server.ts 只注册在 mock 开发模式。生产入口仅调用 Gateway。

## 参考与依赖

以下为开发时读取的远端 HEAD，用于记录参考版本，未引入这些项目的代码。

| 仓库 | SHA |
| --- | --- |
| Tom505915-Zhang/Codex.cpp | 002c0b492722767686e79b063a5f9f0a0db78f93 |
| turtlelnc/MES-Homework | 34af5ce6e4a4f468d41a917653f282cc1c15014f |
| turtlelnc/MES-MoralScore | bba4fd631f5e3cb79ccaf4f6df12760af1dcad7c |

直接依赖的解析版本见 pnpm-lock.yaml。React、React DOM、Zod、eventsource-parser、react-markdown、Vite、Vitest、ESLint、typescript-eslint、eslint-plugin-react-hooks、Prettier 和 @types 包使用 MIT。lucide-react 包标注 ISC，部分图标同时适用其 LICENSE 中的 MIT 条款。TypeScript 和 @playwright/test 使用 Apache-2.0。

## 原业务工作台与附件

工作台地址由服务端授权后返回，配置见 [API 手册](../api/README.md)。管理员从校园集成导入 Excel。语音输入与朗读使用浏览器语音服务，可能需要联网和麦克风权限。识别文本可编辑，需手动发送。跨域工作台只统一外框，内部样式由业务系统管理。默认打开对话，#spaces 可直达信息空间。文件按钮和拖放支持最多 5 个 2 MiB 以内的 JPG、PNG、PDF。AI 批改需在 MSH 配置可用模型并在网关绑定教师、班级、作业和学生身份。
