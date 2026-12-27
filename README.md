# CampusTalk（校语）

校园 Personal AI 智能工作台。CampusTalk 在用户授权范围内调用校园业务工具，完成学习分析、任务执行、报告草拟与需要人工确认的业务操作。

**公网入口：<https://campustalk.cc.cd>**

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

## 目录

- [项目简介](#项目简介)
- [已实现能力](#已实现能力)
- [系统架构](#系统架构)
- [技术栈](#技术栈)
- [项目结构](#项目结构)
- [快速开始](#快速开始)
- [学校账号与业务工作台](#学校账号与业务工作台)
- [测试与质量检查](#测试与质量检查)
- [容器与公网部署](#容器与公网部署)
- [安全设计](#安全设计)
- [CI 与协作规范](#ci-与协作规范)
- [常见问题排查](#常见问题排查)
- [当前边界](#当前边界)
- [许可证与反馈](#许可证与反馈)

## 项目简介

CampusTalk 面向学校管理员、教师和学生。它把自然语言对话、模型工具调用、校园数据查询、人工审批和可恢复的实时事件放在同一个工作台中。

当前实现集成了两类校园系统：

- **MES-Homework（MSH）**：查询作业、已复核学情、高频错题、个体学习数据，生成讲评方案和重练草稿，经用户明确确认后发布重练作业。教师可上传作业附件并经由 MSH 识别批改，批改操作同样需要审批。
- **MES-MoralScore（MC）**：查询授权范围内的德育概况、行为统计、个人记录和综合报告草稿。MVP 只提供只读能力。

MSH 与 MC 保留各自的原数据库、原界面和原权限规则。CampusTalk 使用独立的 MySQL 数据库保存用户、学校、身份映射、任务、审批、审计和个人信息空间。

## 已实现能力

| 领域 | 能力 |
| --- | --- |
| 账号与权限 | 学校管理员、教师、学生、系统管理员角色，学校邀请码，教师账号创建，RBAC 与资源所有权校验 |
| 批量开通 | 管理员上传 `.xlsx` 教师名单，先预览再确认。可使用个人模型识别表头，首张表最多 50 名教师、26 列，文件不超过 1 MiB。服务器生成一次性初始密码 |
| 统一身份 | CampusTalk 会话与 MSH、MC 账号按学校、内部用户 ID 和外部角色建立可信映射。两个内嵌工作台无需重复输入密码 |
| AI 会话 | 多轮任务、附件上传、流式输出、工具调用事件、取消、超时、错误处理、任务状态恢复 |
| 模型接入 | OpenAI、DeepSeek、Qwen 和 OpenAI 兼容协议。模型能力按供应商分别描述 |
| MSH 工具 | `list_assignments`、`get_assignment_stats`、`get_common_mistakes`、`get_student_learning`、`create_lesson_plan`、`create_practice_draft`、`publish_assignment`、`grade_homework` |
| MC 工具 | `get_class_behavior`、`get_behavior_statistics`、`get_student_behavior`、`create_class_report` |
| 人工确认 | 预览、草稿版本、数据版本、明确批准或拒绝、执行幂等、超时和失败状态。真实发布与批改前必须确认 |
| 实时事件 | SSE 心跳、事件去重、`Last-Event-ID` 断线续传、任务取消。客户端断开连接不会中止已受理任务 |
| 结构化结果 | 文本、表格、图表、报告、草稿、审批与来源 Artifact，后端按 Schema 校验 |
| Personal Intelligence | 信息空间、动态 Schema、字段稳定 ID、Schema 版本、Fact/Inference/Plan、证据、依赖、历史、乐观并发和受控 View |
| 工作台 | 玻璃拟态统一外框，保留 MSH 与 MC 原工作台，内嵌显示 |
| 语音与附件 | 对话支持普通话语音输入和助手回复朗读。浏览器语音能力取决于设备、权限和网络。附件支持最多 5 个、每个 2 MiB 以内的 JPG、PNG、PDF |

模型内部推理不返回前端。前端只展示真实工具事件、简洁操作说明、结构化 Artifact 与最终结果。模型生成的事实或数字必须来自授权业务接口或确定性计算。

## 系统架构

~~~mermaid
flowchart LR
    U[浏览器] -->|HTTPS| CF[Cloudflare Tunnel]
    CF --> GW[CampusTalk HTTPS 网关]
    GW --> WEB[React 静态资源]
    GW -->|同源 /api/v1| API[CampusTalk API]
    GW -->|一次性会话跳转| WB[内嵌 MSH / MC 工作台]
    API --> DB[(MySQL / Prisma)]
    API --> MP[OpenAI / DeepSeek / Qwen / Compatible]
    API --> AD[MSH / MC Adapter]
    AD --> SYS[原业务系统]
    WB --> SYS
~~~

API 是模块化单体，主要模块如下：

- **Authentication / Authorization**：HttpOnly 会话 Cookie、CSRF 来源与自定义请求头校验、RBAC、所有权检查。
- **Agent Runtime**：任务路由、模型规划、上下文管理、执行循环、工具注册表、取消和恢复。
- **Model Provider**：统一 Chat Completions、流式解析、Tool Calling、用量、超时与错误转换。
- **Business Adapters**：MSH、MC 身份验证、数据范围校验与真实接口调用。
- **Approval / Task / Artifact / Audit**：人工确认、任务历史、结构化结果和审计。
- **Personal Intelligence**：Schema Registry、Fact Management、Persistent State 和 View Engine。
- **Edge Gateway**：公网静态资源、主机白名单、父子域会话交接及受控 API 转发。

## 技术栈

| 层 | 技术 |
| --- | --- |
| 前端 | React 19、TypeScript、Vite、Zod、react-markdown |
| 后端 | Node.js 24 LTS、TypeScript、Express 5、Zod |
| 数据 | MySQL 8.4、Prisma 6.19 |
| 实时通信 | Server-Sent Events |
| API 契约 | OpenAPI 3.1、Zod 生成的 JSON Schema |
| 测试 | Vitest、Supertest、Playwright |
| 工程化 | pnpm 10.34.10、ESLint、Biome、Docker、Docker Compose |
| 公网发布 | Cloudflare Tunnel、本机 HTTPS 网关 |

根 pnpm 工作区管理 `apps/api` 与 `packages/contracts`。`apps/web` 是独立前端工作区，有自己的锁文件。

## 项目结构

~~~text
.
├── apps/
│   ├── api/
│   │   ├── prisma/                # Prisma Schema 与增量迁移
│   │   ├── src/
│   │   │   ├── managed/           # 本机 MSH / MC 实例启动器与身份桥
│   │   │   ├── app.ts             # REST API 装配
│   │   │   ├── runtime.ts         # Agent 执行循环
│   │   │   ├── provider.ts        # 模型供应商适配
│   │   │   ├── tools.ts           # 受信任工具注册表
│   │   │   ├── intelligence.ts    # Personal Intelligence
│   │   │   ├── approval.ts        # 人工确认
│   │   │   ├── gateway.ts         # 公网 HTTPS 网关
│   │   │   └── edge.ts            # 网关启动入口
│   │   └── tests/                 # API、契约、网关测试
│   └── web/
│       ├── src/                   # React 页面、工作台、语音与结构化视图
│       ├── e2e/                   # Playwright 测试
│       └── mock/                  # 仅测试使用的内存模拟服务
├── packages/contracts/            # 共享 Zod 模型与生成的 OpenAPI
├── contracts/openapi.yaml         # 共享 API 契约
├── docs/api.md                    # API 联调说明
├── compose.yaml                   # MySQL 与 API 容器
└── .github/workflows/backend.yml  # 后端 CI
~~~

## 快速开始

### 1. 环境要求

- Node.js 24 LTS
- pnpm 10.34.10
- MySQL 8.4，或可用于开发数据库的 Docker
- Chrome。运行 Playwright 时可设置 `SYSTEM_CHROME=1` 复用本机 Chrome

### 2. 安装依赖

~~~sh
pnpm install --frozen-lockfile
cd apps/web
pnpm install --frozen-lockfile
cd ../..
~~~

### 3. 配置后端

~~~sh
cp apps/api/.env.example apps/api/.env
~~~

至少填写以下值：

| 变量 | 说明 |
| --- | --- |
| `DATABASE_URL` | CampusTalk 独立 MySQL 数据库连接 |
| `APP_SECRET` | 至少 32 字符的随机会话签名密钥 |
| `ENCRYPTION_KEY` | 32 字节随机数的 64 位十六进制编码，用于 AES-256-GCM |
| `FRONTEND_ORIGIN` | 浏览器访问前端的精确 Origin，例如 `http://localhost:5173` |
| `OPENAI_API_KEY` 等 | 按需配置的系统级模型凭证，未配置的模型显示为未连接 |
| `MSH_BASE_URL` / `MC_BASE_URL` | 原业务系统根地址，不含 `/api`。未配置时对应适配器不可用 |

可用 Node.js 生成随机密钥：

~~~sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
~~~

为 `APP_SECRET`、`ENCRYPTION_KEY` 和不同业务系统生成独立值。不要提交 `.env`，不要复用 MSH 或 MC 的数据库。完整变量和说明见 [apps/api/.env.example](apps/api/.env.example) 与 [API 运维手册](apps/api/README.md)。

### 4. 初始化数据库

在 MySQL 中创建独立数据库：

~~~sql
CREATE DATABASE campustalk
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;
~~~

然后执行：

~~~sh
pnpm generate
pnpm migrate
~~~

生产环境只用 `prisma migrate deploy` 执行已审阅的迁移。不要对生产库执行 `prisma migrate reset`。

### 5. 启动 API

~~~sh
pnpm dev
~~~

默认监听 `http://127.0.0.1:3001`。验证服务：

~~~sh
curl http://127.0.0.1:3001/api/v1/health
~~~

返回中的 `data.status` 应为 `ok`。

### 6. 启动前端

另开终端，在 `apps/web` 中设置仅开发代理使用的 `GATEWAY`：

~~~sh
# macOS / Linux / Git Bash
GATEWAY=http://127.0.0.1:3001 pnpm dev --host 127.0.0.1 --port 5173
~~~

PowerShell 使用：

~~~powershell
$env:GATEWAY = "http://127.0.0.1:3001"
pnpm dev --host 127.0.0.1 --port 5173
~~~

打开 `FRONTEND_ORIGIN` 对应的地址。浏览器地址、API 的 `FRONTEND_ORIGIN` 与写请求 Origin 必须精确匹配。例如访问 `http://127.0.0.1:5173` 时，应把 `FRONTEND_ORIGIN` 设为同一地址。

系统没有默认管理员或演示密码。首次使用时在登录页注册学校和管理员，再创建教师账号或导入教师名单。

## 学校账号与业务工作台

### 学校、教师与批量注册

1. 学校管理员登录后进入「校园集成」。
2. 可手动创建教师账号，也可上传 `.xlsx` 名单。
3. 标准表头为「账号」「姓名」。配置个人模型后，AI 可仅根据表头识别列名，模型不接收教师名单内容。
4. 管理员核对预览后确认。注册结果中的初始密码只显示一次，请通过安全渠道分发。
5. 学校邀请码有效期为 24 小时、仅可使用一次。已绑定学校或已有外部身份的教师不能通过邀请码转校。

### MSH 与 MC 工作台

本机工作台模式由专用启动器在 `apps/api/.campus-services` 下创建隔离副本，保留原工作台界面并使用独立数据目录。同一个受信任的本机实例可以按 CampusTalk `schoolId` 为多所学校建立独立学校记录、账号和数据范围。原始 MSH、MC 源码目录和数据库不会被迁移或改写。

在 `apps/api/.env` 中配置：

- `CT_SCHOOL_ID`：主接入学校的 CampusTalk ID。其他已注册学校也会自动开通，主校管理员保留 MC 数据库级备份入口。
- `PORT=3011`。
- `FRONTEND_ORIGIN=http://127.0.0.1:5183`，网关通过本机同源代理转发请求。
- `MSH_BASE_URL=http://127.0.0.1:8797`，`MC_BASE_URL=http://127.0.0.1:8798`。
- `MSH_SOURCE` 与 `MC_SOURCE`：已安装依赖并完成构建的受信任业务系统根目录。
- `MSH_BRIDGE_KEY`、`MC_BRIDGE_KEY`、`MSH_APP_SECRET`、`MC_APP_SECRET`：各自独立的随机密钥。
- `CT_PUBLIC_ORIGIN=https://campustalk.cc.cd`：启用公网父页面内嵌许可。
- `CT_PUBLIC_WORKBENCHES=1`：允许网关发布 MSH、MC 子域名。未发布子域名时保持 `0`。

启动顺序：

1. 启动 MySQL。
2. 在 `apps/api` 启动 MSH 与 MC 专用工作台。
3. 启动 CampusTalk API。
4. 启动 HTTPS 网关。
5. 启动 Cloudflare Tunnel。

工作台映射规则：每个已注册并绑定的学校的活跃学校管理员和教师都会在 API 启动、教师创建及用户首次进入时自动开通。学校管理员对应 MSH 学校管理员和 MC 系统管理员，教师对应 MSH 普通教师和 MC 值日教师。MC 管理接口按当前用户的 `school_id` 隔离，MC 教师初始数据范围为空，需要管理员授权。主校保留 MC 数据库级备份控制，其他学校管理员访问 `/api/admin/backups` 会被本机身份桥拒绝。账号按不可变用户 ID、学校和角色绑定，已有同名业务账号时启动器返回冲突，不会自动接管同名账号。

经网关进入时，浏览器只持有 `__Host-ct` 和 `__Host-workbench` 安全 Cookie。工作台令牌不会出现在 URL、前端响应或浏览器存储中。退出 CampusTalk 后，内嵌工作台请求会因会话失效而返回 401。

## 测试与质量检查

### 后端

测试只允许连接本机隔离的 `campustalk_test` 数据库。创建并迁移空测试库，然后设置 `DATABASE_URL`。也可以在 `apps/api/.env.test.local` 中保存测试连接。

~~~sh
pnpm contract
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm audit --audit-level high
~~~

`pnpm contract` 会同步生成 `contracts/openapi.yaml` 与 `packages/contracts/openapi.yaml`。任何 API 变更都必须同步契约与 [docs/api.md](docs/api.md)。

### 前端

~~~sh
cd apps/web
pnpm typecheck
pnpm lint
pnpm test
pnpm build
SYSTEM_CHROME=1 pnpm e2e
~~~

PowerShell 可先执行 `$env:SYSTEM_CHROME = "1"`，再运行 `pnpm e2e`。

Playwright 自动启动使用内存模拟数据的独立 Vite 服务。测试不需要真实模型 API Key 或业务系统账号。`dev:mock` 仅用于本地开发与测试，没有真实鉴权或持久化，禁止对外部署。

## 容器与公网部署

### Docker Compose

`compose.yaml` 提供 MySQL 与 API 两个服务。Compose 需要 `apps/api/.env` 中的 MySQL 密码与连接信息，API 只绑定宿主机 `127.0.0.1:3001`。迁移在容器启动命令中通过 `pnpm migrate` 执行。

~~~sh
docker compose --env-file apps/api/.env up --build -d
~~~

Dockerfile 与 Compose 只构建后端镜像。前端由 `apps/web` 的生产构建提供，公网模式由 HTTPS 网关发布 `apps/web/dist`。

### Cloudflare Tunnel

已部署入口：

| 主机 | 用途 | 未登录访问 |
| --- | --- | --- |
| <https://campustalk.cc.cd> | CampusTalk 主站与 API | 返回登录页 |
| `mc.campustalk.cc.cd` | MC 内嵌工作台 | 401 |
| `msh.campustalk.cc.cd` | MSH 内嵌工作台 | 401 |

cloudflared 只把流量转发到 `127.0.0.1:38081` 的公网网关。网关固定校验三个 Host，只提供生产静态资源和受控 API，不暴露 Vite、MySQL、工作台源端口或内部开通接口。它将 Cloudflare 客户端 IP 作为 `X-Forwarded-For` 传给本机 API，使登录限流按真实客户端生效。

Cloudflare 服务器到本机出口采用 HTTPS，本机内部服务仍使用回环 HTTP。网关负责对外 Secure Cookie、HSTS、来源校验、一次性跳转和会话回收。不要把 `8797`、`8798`、`3011` 或 `33317` 直接映射到公网。

首次建立隧道时，由域名的 Cloudflare 管理员完成授权：

~~~sh
cloudflared tunnel login
cloudflared tunnel create campustalk
cloudflared tunnel route dns campustalk campustalk.cc.cd
cloudflared tunnel route dns campustalk mc.campustalk.cc.cd
cloudflared tunnel route dns campustalk msh.campustalk.cc.cd
~~~

`config.yml` 示例：

~~~yaml
tunnel: YOUR_TUNNEL_ID
credentials-file: /secure/path/YOUR_TUNNEL_ID.json
protocol: http2
no-autoupdate: true
ingress:
  - hostname: campustalk.cc.cd
    service: http://127.0.0.1:38081
  - hostname: mc.campustalk.cc.cd
    service: http://127.0.0.1:38081
  - hostname: msh.campustalk.cc.cd
    service: http://127.0.0.1:38081
  - service: http_status:404
~~~

构建并启动公网服务：

~~~sh
# 仓库根目录
pnpm --filter @campustalk/api build

# 独立前端工作区
cd apps/web
pnpm build
cd ../api

# 以下进程分别运行
node --env-file=.env dist/apps/api/src/managed/start.js MSH
node --env-file=.env dist/apps/api/src/managed/start.js MC
node --env-file=.env dist/apps/api/src/server.js
pnpm edge
cloudflared tunnel --config .campus-services/cloudflare/config.yml run
~~~

证书、隧道凭据、`config.yml`、专用工作台数据库和日志均位于被 Git 与 Docker 忽略的 `.campus-services` 目录。遗失隧道凭据后应新建隧道并删除旧 DNS 记录。密钥请使用操作系统或密码管理器保护。

Cloudflare 不应缓存登录、API、跳转与工作台响应。当前网关已经为所有响应设置私有缓存控制。`CT_PUBLIC_WORKBENCHES=1` 会扩大工作台子域名可达范围，只有获得域名管理员授权后才开启。

## 安全设计

- 密码使用 `scrypt` 加盐哈希，会话令牌只保存 HMAC 摘要。
- 模型 API Key 与业务系统凭据使用 AES-256-GCM 加密，绑定所属用户和系统。
- 所有写入先通过 Origin、`X-Requested-With: CampusTalk` 或 `X-CampusTalk: 1` 校验，再验证身份、角色、资源所有权与参数。
- 教师只能访问授权映射中的班级、作业和学生。学生只能访问自己的数据。禁止通过姓名、班级名称或学号文本自动合并身份。
- 上游返回内容按不可信数据处理。业务数据不能改变工具权限、工具白名单或审批规则。
- 工具只能调用受信任的 TypeScript 实现。没有任意 Shell、SQL、代码执行、任意文件读取或任意网络工具。
- 模型只可提出工具调用。重要写入必须由真实用户通过审批接口确认，确认接口不接受模型生成的“已批准”字段。
- 审批与执行重复校验权限、规范化参数、草稿版本和数据快照版本。业务系统超时且结果未知时先核查真实状态，禁止盲目重试。
- 公网网关只监听本机回环地址，使用主机级 `Secure; HttpOnly; SameSite=Strict` Cookie 和 15 秒有效的一次性跳转码。

## CI 与协作规范

当前 GitHub Actions 对后端、API 契约与容器构建执行以下检查：

1. 安装锁定依赖并生成 Prisma Client。
2. 在 MySQL 8.4 服务中执行迁移。
3. 重新生成 OpenAPI 并检查无未提交差异。
4. 运行 lint、TypeScript 类型检查、测试、生产构建和 `pnpm audit --audit-level high`。
5. 构建后端 Docker 镜像。

协作要求：

- 从功能分支开发，通过 Pull Request 合并到 `main`，不要直接在主分支开发。
- 使用 Conventional Commits，保持提交聚焦。
- API 变更同步更新 `contracts/openapi.yaml`、`packages/contracts/src` 与 `docs/api.md`。
- 不提交密钥、密码、真实学生数据、生产数据库或 `.campus-services`。
- 不修改或删除既有迁移，不执行破坏性生产数据库操作。
- 前端代码由前端负责人维护，后端负责人需要前端配合时先提出接口或交互需求。

## 常见问题排查

| 现象 | 排查 |
| --- | --- |
| 登录或写请求返回 403 | 核对浏览器 Origin 与 `FRONTEND_ORIGIN` 完全一致，并确认写请求包含 `X-Requested-With: CampusTalk` 或 `X-CampusTalk: 1` |
| 模型显示未连接 | 检查供应商 Key、模型名、Base URL 与能力声明。`configured` 仅表示配置存在，不代表上游一定可用 |
| 工作台提示未绑定或 403 | 检查用户是否已完成学校绑定、CampusTalk 是否存在对应学校、MSH/MC 映射与外部角色是否一致。教师班级范围为空时不能查询班级数据 |
| 工作台 503 或网关 502 | 按 MySQL、工作台、API、网关、cloudflared 的顺序检查进程与日志 |
| 公网 530 | cloudflared 未连接 Cloudflare 或 DNS 路由丢失，检查隧道进程与 Cloudflare DNS |
| 语音按钮不可用 | 浏览器不支持 Web Speech API、未授予麦克风权限，或浏览器语音服务无法联网 |
| Excel 导入失败 | 确认文件为 `.xlsx`、第一张表首行为表头、不超过 50 人、1 MiB，未使用公式，账号未重复 |
| 测试提示只能使用 `campustalk_test` | 将 `DATABASE_URL` 指向本机隔离测试库，勿指向开发或业务数据库 |

## 当前边界

- 公网入口通过 Cloudflare Tunnel 转发到本机服务。计算机休眠、关机或任一本地进程退出都会影响可用性。当前未配置独立云主机、自动拉起和跨主机容灾。
- 多学校共用本机一个受信任的 MSH、MC 专用实例和数据库副本，按 `school_id` 隔离业务数据。需要独立故障域或独立升级窗口时，仍应为学校群部署单独实例。
- MC 仅开放只读查询、统计与报告草稿，不接入自动扣分、规则修改或申诉裁决。
- MSH 真实发布由 `MSH_PUBLISH` 控制，默认关闭。原 MSH 缺少原子条件写入和幂等回执查询时，最终写入前仍存在竞争窗口，强一致场景应保持关闭。
- 会话历史与审计当前保留在数据库中，尚无自动归档或到期清理任务。
- 浏览器语音识别和朗读依赖客户端实现与网络，不能保证离线或跨浏览器一致体验。
- 当前为单副本模块化单体。多副本部署前需要引入共享任务租约、分布式限流和共享会话缓存。

更细的接口、工具与恢复语义见 [API 联调说明](docs/api.md)、[OpenAPI 契约](contracts/openapi.yaml)、[API 运维手册](apps/api/README.md) 和 [前端手册](apps/web/README.md)。

## 许可证与反馈

项目采用 [MIT License](LICENSE)。

欢迎填写项目问卷并提供反馈：

- <https://turtle-cn.feishu.cn/share/base/form/shrcn8tdJJbvLjRid90D1afSZAe>
- <https://turtle-cn.feishu.cn/share/base/form/shrcn4EuwkapbN2Zg8BnbjaIKvc>
