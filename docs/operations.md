# 校语运维手册

[中文说明](../README_zh.md) · [安全指南](../SECURITY_zh.md) · [开发指南](development.md) · [接口指南](api.md)

除特别说明外，在仓库根目录运行命令。使用 Node.js 24、pnpm 10.34.10 和 MySQL 8.4。首次运行请先按[开发指南](development.md)设置独立数据库、密钥和浏览器来源。基础服务无需接入模型或校园业务系统即可注册账号。

## 账号与学校

1. 在登录页选择「注册学校」创建学校和管理员。学校名称由注册人填写，接入业务系统前应另行核实身份。
2. 在「校园集成」创建教师账号，或向已自行注册的教师发放邀请码。邀请码仅限一次，有效期 24 小时，重新生成后旧码失效。已绑定学校或具有关联身份的教师无法使用邀请码转校。
3. 批量导入使用无公式的 `.xlsx` 文件。第一张表首行为表头，最多 26 列、50 名教师和 1 MiB。使用「账号」「姓名」两列，省略姓名列时默认使用账号。启用模型辅助匹配时只发送表头。
4. 创建预览的管理员应在十分钟内核对并确认。初始密码只显示一次，请私下分发。若 `pending` 列出了工作台，先检查对应服务，再尝试进入工作台，无需重复导入。

命令行创建用户时，清除 `CT_SYSTEM`，临时设置 `CT_USERNAME`、`CT_PASSWORD`（12 至 256 字符）、`CT_SCHOOL` 和 `CT_ROLE`。角色可选 `TEACHER`、`STUDENT`、`PARENT`、`SCHOOL_ADMIN` 或 `SYSTEM_ADMIN`。运行 `pnpm --filter @campustalk/api provision` 后清除临时变量。这条命令只创建用户。需要建立学校及其管理员关系时，请走学校注册流程。权限定义见 [core.ts](../apps/api/src/core.ts)。

## 模型提供商

用户可在「模型提供商」添加个人模型，填写模型 ID 和 API Key，按模型实际能力选择工具调用。测试连接会发送简短请求，可能产生费用。`configured` 只表示已有配置。

共享模型在 `apps/api/.env` 中配置。使用 `OPENAI`、`DEEPSEEK`、`QWEN` 或 `COMPATIBLE` 前缀，至少同时提供 `_API_KEY` 和 `_MODEL`。地址和能力默认值见 [provider.ts](../apps/api/src/provider.ts)。

- [OpenAI](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create) 使用 `max_completion_tokens`。
- [DeepSeek](https://api-docs.deepseek.com/api/create-chat-completion/) 关闭 thinking。
- [Qwen](https://www.alibabacloud.com/help/en/model-studio/compatibility-of-openai-with-dashscope) 按账号地域选择兼容模式地址，使用 `enable_thinking=false`。
- 兼容服务需设置可信的 `COMPATIBLE_BASE_URL`，服务端会追加 `/chat/completions`。仅在确认支持工具调用后修改 `COMPATIBLE_CAPABILITIES`。变更服务地址后应重新输入对应的个人密钥。

服务启动时会把共享模型配置写入 MySQL。撤销时先停用供应商凭据，再清理保存的配置。删除环境变量不会删除已有配置。切勿将凭据放进 Vite 环境或日志。

## 校园工具授权

[MSH](https://github.com/turtlelnc/MES-Homework) 与 [MC](https://github.com/turtlelnc/MES-MoralScore) 分别授权。`MSH_BASE_URL` 和 `MC_BASE_URL` 填写系统根地址，省略 `/api`。打开工作台和通过工具读取班级数据是两项独立权限。

绑定已有业务账号前，核对用户、学校、班级、作业和学生的不可变 ID。通过受控终端临时注入以下变量，分别运行 `pnpm --filter @campustalk/api provision`，完成后清除变量。该操作会更新对应用户和系统的现有映射。

| 变量 | 含义 |
| --- | --- |
| `CT_USERNAME`、`CT_SYSTEM` | 校语账号和 `MSH` 或 `MC` |
| `CT_EXTERNAL_ID`、`CT_EXTERNAL_ROLE` | 对应业务用户 ID 和角色。MSH 工具要求非校管理员的 `teacher`，MC 工具要求 `DUTY_TEACHER` 或 `MORAL_AFFAIRS` |
| `CT_SESSION` | 用户本人当前的 `sc_session` 或 `mse_session` 值，过期后需重新授权 |
| `CT_SCOPE` | 经过核验的 JSON 映射，结构见下方示例 |

```json
{
  "school": "externalSchool",
  "classes": [{
    "id": "classA",
    "label": "八年级二班",
    "externalId": "verifiedClass",
    "assignments": ["verifiedAssignment"],
    "students": [{"id": "studentA", "externalId": "verifiedStudent"}]
  }]
}
```

调用工具时，适配器会查询 `/api/me` 校验外部身份。MSH 依靠作业白名单限定范围，新增作业后需同步更新。MC 通过 `externalId` 限定班级，查询学生时还校验所属班级。跨系统报告要求两边的内部班级 ID 经人工核验。严禁按姓名或班名自动匹配。

## 可选的本机工作台

仅在受信任的本机使用此模式。同一主机的 Cookie 不按端口隔离。启动器使用单独的数据目录并链接上游依赖，升级前请核对源码兼容性。参考版本为 MSH 0.2.4-rc1 和 MC 0.1.0-rc1。

1. 在 `apps/api/.env` 中设置主校的 `CT_SCHOOL_ID`、`PORT=3011`、`FRONTEND_ORIGIN=http://127.0.0.1:5183`、`MSH_BASE_URL=http://127.0.0.1:8797` 和 `MC_BASE_URL=http://127.0.0.1:8798`。该模式使用本机 HTTP，保留 `NODE_ENV=development`。
2. 将 `MSH_SOURCE` 和 `MC_SOURCE` 指向已安装依赖并构建完成的可信源码根目录。为 `MSH_BRIDGE_KEY`、`MC_BRIDGE_KEY`、`MSH_APP_SECRET`、`MC_APP_SECRET` 各生成一组独立的 32 字节随机数，编码为十六进制。妥善备份密钥及 `apps/api/.campus-services` 下各系统的数据。
3. 启动 MySQL，运行 `pnpm --filter @campustalk/api build`。在独立终端分别运行 `pnpm --filter @campustalk/api workbench MSH`、`pnpm --filter @campustalk/api workbench MC` 和 `pnpm dev`。
4. 另开终端运行 `GATEWAY=http://127.0.0.1:3011 pnpm dev:web --host 127.0.0.1 --port 5183 --strictPort`。登录后检查两个工作台的学校、账号和权限。

API 启动时会为已注册学校的活跃管理员和教师尝试开通账号。教师创建或进入工作台时也可触发开通。每校按 `school_id` 隔离，多个学校共用同一实例。管理员映射为 MSH 学校管理员和 MC 系统管理员，教师映射为普通教师和值日教师。初始班级范围为空。遇到同名冲突时先核实映射。仅主校管理员可使用 MC 数据库级备份功能。

## 写入与恢复

默认 `MSH_PUBLISH=false`，生成练习草稿不会发布作业。开启前须取得授权并复核映射。批改有独立审批，确认后可向 MSH 发送附件。MSH 可能按自身策略自动复核。MC 工具仅查询数据。

审批有效期十分钟。修改草稿或发现 `SOURCE_CHANGED` 时应重新获取预览。MSH 在最后读取和写入之间仍有竞争窗口，要求原子条件写入的场景应保持发布关闭。出现 `VERIFY_IN_MSH` 时，用授权账号核查作业列表、提交编号、题号、创建时间和审计记录。禁止自动重试或清除写入占位。重启后未完成的执行可能标为 `interrupted`。

## 班务与交棒（CampusRelay）

V0.5.0 的迁移 `20270101192550_relay_v05` 新增 10 张表：`ClassRoom`、`ClassMember`、`RelayTask`、`RelayEvent`、`WorkflowRule`、`ImprovementProposal`、`TrialRun`、`PointLedger`、`PointAppeal`、`CounterExample`。升级前按上文保存快照并验证恢复；新表纳入备份、访问控制与保留策略（当前无自动到期清理任务）。

V0.7.0 的迁移 `202701020715_learning` 新增 `FamilyLink`、`LearningEvent`、`LearningRecipient` 三张学习与监护表，同样只新增表、索引和外键。`PARENT` 账号只可访问 `/learning/*` 中被授权的绑定、看板和问答范围；邀请码仅保存 HMAC 摘要、30 分钟过期、由绑定的家长账号单次接受。班级成员停用、任期届满或被重新加入时会撤销旧监护绑定并逐链接写审计；恢复访问必须由教师重新邀请并由家长接受新码。上述三表纳入备份、访问控制与保留策略，当前无自动到期清理任务。

- 权限：每条班级路由在服务端校验学校归属、班级成员在岗与任期；同校 `SCHOOL_ADMIN` 缺少成员记录也按班主任解析并可在 `GET /classes` 中看到本班。外校与非成员返回 403。学生只见获授权任务。
- 反例样例：`classId` 为空是公开样例（教师/管理员可写，登录用户可读）；带 `classId` 的班级记录仅本班成员可读、仅该班教师可写。迁移与巡检时不要把班级记录当作公开数据导出。
- 积分：履职分需已完成班务、改进分需提案、验证分需试行与依据引用、公共积分需规则版本与目标引用；审核与申诉裁决需教师。账本只追加：纠错通过申诉裁决追加负值冲正，原始流水保留；汇总会把原始与冲正成对相抵。禁止直接 UPDATE/DELETE 流水行。
- 规则：保存草稿不会停用当前生效规则；只有激活版本替换生效规则；模型与提案不改变生效规则。核验退回 `needs_evidence` 时仅任务负责人可补交佐证并重新进入待核验。
- 尚未实现后台周期调度与提醒（`recurrence` 仅随任务保存），也没有对 Relay 页面的自动浏览器巡检；上线前请按 [docs/aiy/STATUS.md](aiy/STATUS.md) 记录的人工验证项复核，并确认 [docs/aiy/SECURITY.md](aiy/SECURITY.md) 的已知局限。
- 发布状态：已发布的 `v0.5.0` 标签与 Release 指向修复前提交 `08792b5`；审查修复已通过 PR #21 合并为 `ed7e7a6`（后续文档同步经仅含文档的 PR 合入），发布新版本前不要移动标签。详见 [docs/aiy/RELEASE_v0.5.0.md](aiy/RELEASE_v0.5.0.md)。

## 容器与维护

[Compose](../compose.yaml) 提供 MySQL 和 API。在 `apps/api/.env` 中为 `MYSQL_PASSWORD` 和 `MYSQL_ROOT_PASSWORD` 设置不同的长随机十六进制值。Compose 覆盖 API 的数据库地址，启动时执行迁移，宿主机通过 `127.0.0.1:3001` 访问 API。Web 需单独启动或构建。

```sh
docker compose --env-file apps/api/.env up --build -d
curl http://127.0.0.1:3001/api/v1/health
```

正式部署使用 HTTPS、同源静态文件和 `NODE_ENV=production`。关闭 SSE 缓冲，设置足够的读取超时，限制日志访问。当前使用单副本。扩容前需引入共享任务租约和限流。

- 迁移前保存数据库快照并验证恢复。分离迁移账户与应用账户，通过发布作业执行已审阅的迁移。回退时先停止写入，使用与当前数据库兼容的版本。禁止用 reset 回滚。
- 在接触真实数据前确定授权、保留、加密备份与删除流程。会话删除为逻辑删除，任务和审计记录独立保存。
- 独立测试库的配置见[测试说明](development.md#test-in-isolation)。在 `apps/api` 中可使用 `node --env-file=.env.test.local --import tsx tests/campus-smoke.ts <MSH临时副本> <MC临时副本>` 验证已安装依赖的隔离副本。仅使用虚构数据。
- 模型探测需显式提供对应的 `_BASE_URL`、`_API_KEY` 和 `_MODEL` 以及应用配置。在 `apps/api` 运行 `node --env-file=.env --import tsx tests/model-smoke.ts openai`，也可选择 `deepseek`、`qwen` 或 `compatible`。此测试会产生真实请求，可能计费。

## 适配器参考版本

原始联调记录中核对过的源码如下。升级上游时，应重新验证接口、角色和数据范围。校语在 TypeScript 中实现自己的任务循环和工具注册表。工作台运行时需另行提供相应源码。

| 参考项目 | 复核依据 |
| --- | --- |
| [MES-Homework](https://github.com/turtlelnc/MES-Homework/tree/34af5ce6e4a4f468d41a917653f282cc1c15014f) | 按已复核明细和稳定学生标识核对错题统计 |
| [MES-MoralScore](https://github.com/turtlelnc/MES-MoralScore/tree/bba4fd631f5e3cb79ccaf4f6df12760af1dcad7c) | 按学校和班级核对行为概况及授权学生记录 |
| [Codex.cpp](https://github.com/turtlelnc/Codex.cpp/tree/41a95cc500b8b28b16631a42181b413cf02bf31a) | 工具参数流、上下文预算与执行轮次 |

## v0.7.0 单机验证

生产环境使用 `NODE_ENV=production`、HTTPS 来源、专用 MySQL 用户和相互独立的会话及加密密钥。原生部署可用 `CT_BIND_HOST=127.0.0.1` 在反向代理后运行 API。启动完成后，`GET /api/v1/health` 检查 MySQL；依赖不可用时返回 503。由服务管理器向 API 发出 SIGTERM 可停止接收新请求、结束 SSE 并在限时内等待任务与数据库连接关闭。重启后需先核验状态不明的外部写入。

[单机验证](capacity.md)记录测试库、负载、目标规格、恢复演练和数据解读方式。[Rust 运维说明](rust.md)说明如何构建及部署 Wasm、用影子模式对比结果，以及通过 `RELAY_COMPUTE=ts` 恢复 TypeScript 路径。发布前备份库和加密密钥。[v0.7.0 升级与降级说明](aiy/RELEASE_v0.7.0.md)

## v0.8 candidate

Apply `pnpm migrate` after backup on an isolated upgrade copy first. Keep one API instance. The API Dockerfile uses BuildKit. In an environment requiring a private CA, pass a trusted public certificate bundle at build time with `docker build --secret id=build_ca,src=/etc/ssl/certs/ca-certificates.crt -f apps/api/Dockerfile -t campustalk:local .`. Omit that flag on standard networks. No private key, env file or runtime credential belongs in the context. The container retains the TypeScript fallback. This build alone does not verify production recovery. See the [candidate notes](aiy/RELEASE_v0.8.0.md).
