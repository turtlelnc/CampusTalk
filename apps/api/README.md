# 校语 API 运维手册

## 本机开发

使用 Node 24 LTS、pnpm 10.34.10、MySQL 8.4。从仓库根目录运行。前端 apps/web 自带独立的 pnpm 12 工作区和锁文件，根 pnpm 10 工作区仅管理 API 和契约。复制 apps/api/.env.example 为 apps/api/.env，设置独立库 DATABASE_URL、至少 32 字符随机 APP_SECRET、64 位十六进制 ENCRYPTION_KEY 和精确的 FRONTEND_ORIGIN。用密码管理器生成不同的随机值，保管解密密钥备份。不要使用业务系统的数据库。

```sh
pnpm install --frozen-lockfile
pnpm generate
pnpm migrate
pnpm dev
curl http://127.0.0.1:3001/api/v1/health
```

登录页可注册学校及其管理员。教师可以自行注册，学校管理员也可在校园集成中创建教师账号。管理员生成的学校邀请码有效期 24 小时，使用一次或重新生成后失效。教师登录后在校园集成中输入邀请码。已绑定学校或已有外部身份的教师不能通过邀请码转校。学校名称由注册人填写，不代表经过认证。MSH 和 MC 需按下节独立授权。

通过命令行创建用户前在当前终端安全注入 CT_USERNAME、CT_PASSWORD（至少 12 字符）、CT_SCHOOL、CT_ROLE（TEACHER、STUDENT、SCHOOL_ADMIN 或 SYSTEM_ADMIN）。执行 `pnpm --filter @campustalk/api provision`，完成后清除临时环境变量。无默认管理员或预置密码。角色权限矩阵位于 src/core.ts。学生可操作自己的会话、任务及空间，上游 staff 接口对学生关闭。

## 接入上游

登录后可从「模型提供商」添加个人模型，填写模型 ID 和 API Key，按实际能力选择工具调用。个人密钥以 AES-256-GCM 加密保存到所属用户的 Document。测试连接会提交一条简短的流式请求，可能产生费用。用户可自行移除个人配置。

Gateway 使用服务端配置的提供商地址。部署者可通过 COMPATIBLE_BASE_URL 开放兼容服务，地址应指向可信的 API 根路径，服务端会追加 /chat/completions。更换服务地址后，用户需要重新输入对应密钥。

如需提供系统共享模型，在 .env 中设置对应服务的 API_KEY、MODEL、BASE_URL。Qwen 按账号地域选端点。启用的模型由管理员选择支持工具调用的流式 Chat Completions 模型。compatible 默认关闭工具调用，确认能力后再改 COMPATIBLE_CAPABILITIES。启动时密钥以 AES-256-GCM 加密写入 MySQL。移除环境变量不会清除已有数据库配置，停用时应撤销供应商凭证并由管理员移除对应配置。configured 表示已配置，不代表远端在线。超时或限流返回错误，无自动重试。

- [OpenAI Chat Completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create) 使用 max_completion_tokens。
- [DeepSeek](https://api-docs.deepseek.com/api/create-chat-completion/) 关闭 thinking，避免把推理内容再送入会话。
- [Qwen](https://www.alibabacloud.com/help/en/model-studio/compatibility-of-openai-with-dashscope) 使用兼容模式和 enable_thinking=false。
- [OWASP CSRF](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html) 的来源校验和自定义请求头适用于这里的同站浏览器。

MSH_BASE_URL 和 MC_BASE_URL 不含 /api。学校管理员在线下核验用户、学校、班级、作业及学生 ID 后，通过受控运维终端再次执行 provision。提供 CT_USERNAME、CT_SYSTEM（MSH 或 MC）、CT_EXTERNAL_ID、CT_EXTERNAL_ROLE（MSH teacher，MC DUTY_TEACHER 或 MORAL_AFFAIRS）、CT_SESSION（该用户自己的 sc_session 或 mse_session 值，过期后重新授权）、CT_SCOPE（如下 JSON）。每个系统分别绑定。请求会用 /api/me 校验外部身份，禁止管理员万能凭证。仅当两边同一内部班级 ID 均经人工核验后才开启跨系统报告。

```json
{"school":"externalSchool","classes":[{"id":"classA","label":"八年级二班","externalId":"verifiedClass","assignments":["verifiedAssignment"],"students":[{"id":"studentA","externalId":"verifiedStudent"}]}]}
```

MSH 没有返回可信的班级主键，必须维护 assignments 白名单。新增作业后同步更新，最近一次的范围限白名单。MC 使用 externalId 限定班级，个人记录还核对 student.classId。严禁按姓名或班名自动匹配。用户自填的个人空间数据不作为业务统计。上游内容及模型文字都不应被当作已验证的业务结果，前端仅依据 Artifact 和审批回执显示业务数据。

## 发布与恢复

默认 MSH_PUBLISH=false。草稿不会发起 POST。经校方授权、映射复核、测试确认后才可开启。用户须在 10 分钟内明确确认。审批按题号、数据快照和用户去重。原 MSH 缺少条件写入、幂等键和按客户端键查回执的接口，最后一次读取和写入之间仍有竞争窗口。对强一致性有要求时保持关闭，待 MSH 支持原子版本校验和回执查询。出现 VERIFY_IN_MSH 时管理员用本人授权账号核对作业列表、题目、创建时间和审计记录，禁止自动重试或清除发布占位。重启将处理中任务标记 interrupted，不重放未知写入。重新发消息可继续对话。

## 测试与部署

本机另建 campustalk_test 空库，单独终端将 DATABASE_URL 指向 127.0.0.1 的该库，执行 pnpm migrate。测试只允许本机该库，也可在 apps/api/.env.test.local 设置该连接。测试写入隔离样本，勿共用业务库或运行中的开发实例。

```sh
pnpm contract
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm audit
docker compose --env-file apps/api/.env up --build -d
```

Compose 另需 MYSQL_PASSWORD 与 MYSQL_ROOT_PASSWORD，使用不同的长随机十六进制值。数据库仅在 Compose 内网可见，API 绑定宿主机 127.0.0.1:3001。在生产中配置 NODE_ENV=production、HTTPS 同站前端、TLS 反代、禁用 SSE 缓冲、长读取超时、单副本、数据库备份及日志访问控制。先审阅迁移并在预发验证。生产建议分离迁移账户与应用账户，通过发布作业执行 prisma migrate deploy，应用仅执行 node dist/apps/api/src/server.js。不得用 reset 回滚。先停止流量并保存数据库快照，再回退兼容镜像。上线前确定学生数据保留期、同意机制、加密备份与删除流程。当前会话删除为逻辑删除，任务和审计独立保存，尚无自动数据清理任务。

GitHub Actions 校验 PR 和镜像构建，不自动推送生产。生产目标、凭证和审批策略尚未配置。当前单体以 Document 保存归属用户的会话、消息、任务、审批、信息空间聚合及索引，按 revision 乐观更新，TaskEvent 以任务和序号为联合主键。大空间会整体读写，列表目前在应用层分页。多副本前须引入分布式任务租约和共享限流。

## 复核基线

三个仓库均为 MIT。本项目没有复制其源码。Node 依赖版本由根锁文件固定，直接依赖见 package.json。Express、Helmet、Multer、cookie、express-rate-limit、Zod、eventsource-parser 为 MIT，Prisma Client 为 Apache-2.0。

- MSH 34af5ce6e4a4f468d41a917653f282cc1c15014f，server/index.mjs 和 analysis.mjs。使用真实已复核明细，按 studentKey 去重，拒绝姓名回退。仅明确题号才可使用 mistakes-to-assignment。
- MC bba4fd631f5e3cb79ccaf4f6df12760af1dcad7c，server/app.mjs、core.mjs、auth.mjs、analytics.mjs 和 ledger.mjs。仅查询概况、行为分类和授权学生记录，不接入记分、规则与申诉写操作。
- 草案中的 Tom505915-Zhang/Codex.cpp 返回 404。实际参考 turtlelnc/Codex.cpp 41a95cc500b8b28b16631a42181b413cf02bf31a。参考 codex_api.inc 的增量工具参数、codex_context.inc 的上下文预算和 codex.cpp 的轮次执行。独立实现 TypeScript 工具白名单及任务事件。无 Shell、插件、文件浏览、任意网络或 SQL 工具。

从 apps/api 运行 `node --env-file=.env.test.local --import tsx tests/campus-smoke.ts <MSH临时副本> <MC临时副本>`，要求两份锁定源码已装后端依赖，使用仓库夹具。模型在线探测需设置明确的 BASE_URL、API_KEY、MODEL 和应用密钥，执行 `node --env-file=.env --import tsx tests/model-smoke.ts openai`，可替换为 deepseek、qwen、compatible。只发送固定 ping 探测，会产生供应商费用。


## 本机学校工作台

此模式运行在受信任的本机。不要将 8797 或 8798 直接映射到公网。本机 Cookie 不按端口隔离，同一主机的其他服务也必须受信任。需要通过公网访问时，应使用下文的 Cloudflare HTTPS 网关，由网关隔离不同主机的安全 Cookie 并完成一次性会话交接。专用副本保留原界面，使用独立数据目录，不复制原数据库、密钥和演示账号。同一个实例可服务多个已注册学校，各校以 CampusTalk `schoolId` 建立独立学校记录、账号和业务数据范围。

1. 在 apps/api/.env 设置 CT_SCHOOL_ID 为主接入学校的已注册 ID，FRONTEND_ORIGIN=http://127.0.0.1:5183，PORT=3011，MSH_BASE_URL=http://127.0.0.1:8797，MC_BASE_URL=http://127.0.0.1:8798。其他已注册学校也会自动开通。为两组 BRIDGE_KEY 和 APP_SECRET 分别生成独立的 32 字节随机十六进制字符串并保管。MSH 密钥变更影响模型配置解密。
2. MSH_SOURCE 指向已安装依赖及构建的 MSH 0.2.4-rc1 根目录，MC_SOURCE 指向 MC 0.1.0-rc1 根目录。仅使用可信源码。启动器复制服务和前端构建，挂接原依赖目录，在副本注册身份桥、限制内嵌来源并禁用首位教师自动升权。升级前核查源码标记。保护并备份 .campus-services 下各自的 data。
3. 在 apps/api 用 Node 24 执行 pnpm build，分别运行 pnpm workbench MSH、pnpm workbench MC 和 pnpm dev。apps/web 设置 GATEWAY=http://127.0.0.1:3011 后运行 pnpm dev --host 127.0.0.1 --port 5183。
4. 所有已完成学校绑定的活跃学校管理员和教师会在 API 启动、教师创建及首次进入工作台时自动开通，各校使用独立的 `school_id`。校管理员映射为 MSH 学校管理员与 MC 系统管理员，教师映射为 MSH 普通教师和 MC 值日教师，初始班级范围为空，由管理员授权。Agent 仍需单独配置可验证的班级等映射。已有同名冲突须人工核对。MC 的数据库级备份列表和执行仅主校（CT_SCHOOL_ID）管理员可用，其他学校管理员由桥接层拒绝访问相关接口。退出 CampusTalk 后内嵌服务拒绝后续请求。

## Cloudflare Tunnel 入口

campustalk.cc.cd 使用单独的命名隧道。cloudflared 将请求交给仅监听 127.0.0.1:38081 的 edge。它只提供 apps/web/dist 与受控 API 转发，不对外提供 Vite、数据库、工作台内部开通接口或本地凭据。主机名白名单固定。不要对登录、API、跳转和工作台设置强制缓存。

在本机配置 CT_PUBLIC_ORIGIN=https://campustalk.cc.cd，保留 FRONTEND_ORIGIN 指向本机。构建 apps/web 和 apps/api。恢复服务时先启动专用 MySQL 与工作台，随后在 apps/api 运行以下各进程。无需启动 Vite。

~~~sh
node --env-file=.env dist/apps/api/src/managed/start.js MSH
node --env-file=.env dist/apps/api/src/managed/start.js MC
node --env-file=.env dist/apps/api/src/server.js
pnpm edge
cloudflared tunnel --config .campus-services/cloudflare/config.yml run
~~~

工作台子域名需独立取得 DNS 发布许可，配置两条 DNS 记录后设置 CT_PUBLIC_WORKBENCHES=1 并重启 edge。开启后，主站和子域名使用各自的 Secure、HttpOnly、SameSite=Strict 主机 Cookie。一次性跳转码限定目标域且 15 秒失效。不要在日志中记录跳转路径和 Cookie。账号授权证书、单隧道凭据、配置和日志放在 Git 与 Docker 排除目录，运行隧道只需单隧道凭据。保持本机在线。该模式依赖本机数据库与服务，未配置跨主机容灾。
