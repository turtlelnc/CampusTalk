# PR #25 合并与发布门禁（PR25_RELEASE_GATES）

- 评估日期：2027-01-02
- 评估对象：CampusTalk PR #25（基线 head `dae99af`）及本次修复分支 `fix/pr25-security-release-hardening`。
- 原则：**代码可合并 ≠ 产品可正式发布**。以下结论严格区分原始 PR、修复 PR、代码合并门禁与生产发布门禁。

## 1. 最终建议（先看这里）

| 决策对象 | 建议 | 条件/说明 |
| --- | --- | --- |
| 原始 PR #25 当前 head `dae99af` 原样合并 | **NO-GO（阻断合并）** | 确认存在旧规则升级兼容阻断（P0-02-A）、条件性监护同意撤销缺口（P0-01-A）、改进分与采纳门禁分叉（P0-02-C）、回滚安全门禁/状态一致性、Worker 503/前端 320px/焦点等缺陷；必须先纳入修复提交 |
| 修复分支 `fix/pr25-security-release-hardening` 合并（代码门禁） | **条件 GO** | 本次已修复确认的代码级合并阻断并补回归，本地完整回归通过；**前置条件：新提交在 GitHub Actions `verify`（含新 Wasm 构建、SQL、e2e、audit、docker build）通过，并由维护者完成最终 diff 复核/审批**；不自动合并 |
| 正式发布 v0.7.0 / 真实学校上线 | **NO-GO（阻断发布）** | 真实监护核验、真实 MSH/MC、付费模型安全与质量、目标资源档位、生产恢复演练、真实辅助技术、真实师生 UAT 均未完成；即使代码合入也只能作为受控候选/默认关闭未验收能力 |

## 2. 合并门禁（Merge Gate）

### 2.1 已在本次修复关闭的阻断/高风险

| 项 | 基线状态 | 修复后证据 |
| --- | --- | --- |
| v0.6 旧规则读取兼容（P0-02-A） | 阻断：升级后旧 active 规则可导致 `/rules`、history、twin、rollback、再保存 422 | `storedRule()` 回退 + 旧提案候选兼容；`twin-routes.test.ts:164` 通过 |
| 家庭绑定到期/重新入班撤销（P0-01-A） | 条件阻断：旧家长绑定随学生重新入班自动恢复 | `revokeFamilyLinks` + addMember/updateMember；`learning-hardening.test.ts:121` 覆盖到期、续期、停用、重新邀请、旧码失效、逐链接审计 |
| 改进分审批与采纳门禁分叉（P0-02-C） | 高风险一致性：成员失效/规则变更后仍可能记分 | 共享 `assertProposalEligible`；`twin-routes.test.ts:187` 通过 |
| rollback 绕过安全校验（P0-02-B） | 中风险：不安全 superseded 行可被回滚激活 | `target_version>0` 复用 reviewRule/structure；`twin-routes.test.ts:216` 通过；v0 基线例外显式化 |
| Worker 构造同步错误 500（P0-02-G） | 低中风险：违背 503 降级约定；source 模式污染目录 | 503 映射 + TEMP/TMP；`rust-worker.test.ts:78` 通过；不再生成 `apps/api/undefined/` |
| 家长端 320px/200% 破版（P1-08-A） | 高优先级可访问性/响应式阻断 | CSS 修复；live E2E 200% 几何、44px 目标通过 |
| Twin 焦点竞态/失败丢焦点（P1-08-B） | 中高可访问性 | useEffect/aria-disabled/role=region；mock E2E 成功/失败焦点用例通过 |
| 学习幂等重放 revision、rollback replay status、diff 顺序误报、`%72oot` 校验、MSH 学习测试缺口、i18n/错误聚焦/模态关闭/soak 口径等 | 低/中或证据缺口 | 见 [PR25_FIXES](PR25_FIXES.md) 与 [PR25_TEST_RESULTS](PR25_TEST_RESULTS.md) |

### 2.2 当前合并清单

- [x] 无已知未修复的 P0 漏洞/跨租户泄漏/事务半写/重复积分/数据丢失迁移。
- [x] 新增缺陷有回归测试；既有测试未删除、未改弱期望；本地 API 163/Web 16/Rust 3/mock 27/live 5/audit/restore 演练通过。
- [x] 迁移 SQL 审阅：纯新增三表 + FK/唯一索引；旧行升级与恢复演练通过。
- [ ] **新修复提交的远端 GitHub Actions `verify` 必须通过**（本文件定稿时修复分支尚未推送；原始 `dae99af` 的 run `53275457469` 成功不能替代新提交 CI）。
- [ ] 维护者审阅并批准修复 PR；不得由自动流程直接合并/发布。
- [ ] 若仓库分支保护要求额外 review/至少一名独立审批，则按 GitHub 实际规则完成后再合并。

## 3. 发布门禁（Release Gate）— 均未关闭

以下项目在获得真实证据前，阻断正式发布对应能力；允许代码保留但必须默认关闭/不可绕过，且不影响已上线能力（例如 `RELAY_COMPUTE=ts` 默认、`MSH_PUBLISH=false` 默认）。

| 编号 | 发布阻断项 | 当前证据/缺口 | 所需账号、权限、资源与数据 | 验收负责人（角色） | 通过标准 |
| --- | --- | --- | --- | --- | --- |
| RG-01 | 真实学校监护身份核验与家长访问 | 仅合成教师/家长/学生数据；无学校真实流程/授权记录；代码只强制 128-bit 一次性码与教师 `verified:true` 声明 | 试点学校书面授权；学校管理员 owner 账号；虚构/去标识化试点班与家长账号；学校监护核验流程/政策文件；不回传真实学生敏感数据到非授权环境 | 学校信息管理员 + 数据保护负责人 + 项目安全负责人 | 学校按政策完成至少一轮真实核验与绑定；外校/非绑定家长/旧码/过期码/已撤销/停用成员/到期重入班均拒绝；家长只看到绑定孩子投影；审计可追溯；签字确认 |
| RG-02 | 真实 MSH / MC 集成 | 仅本地模拟上游与历史 v0.5/v0.6 联调自述；v0.7 新 MSH 学习导入无真实上游记录；MC 真实环境未复跑 | 经授权的 MSH/MC 测试实例（或隔离副本）；测试账号会话 `sc_session`/`mse_session`；`CT_SCOPE` 已核验映射；`MSH_PUBLISH=false` 起步；虚构/授权数据 | 集成负责人 + 信息安全负责人 | 新 MSH 导入（列表、题干/知识点/revision、SOURCE_CHANGED、无复核数据、白名单）真实通过；既有 smoke 通过；撤销/失效会话被拒；无越权/重复写入；真实联调记录与数据范围签字 |
| RG-03 | 付费 AI 模型安全与质量 | 无真实模型凭证；仅 fixture provider；提示注入、越权工具调用、数据泄漏、超时降级、费用未真实验收 | 经批准的模型供应商账号与 API Key（独立测试项目/预算）；供应商数据条款确认；不发送真实学生数据或取得明确授权；红队测试集 | AI 安全负责人 + 数据保护负责人 + QA | 无未授权数据外发/密钥泄漏；提示注入不能越过工具权限或伪造学习核验；超时/限流/失败有降级；输出质量人工评审达标；费用记录；学校/家长告知与同意 |
| RG-04 | 目标资源档位容量与稳定 | 仅有 16 逻辑 CPU/16 GiB Windows 开发宿主的未限定描述性结果；历史 Cloud 无强制 cgroup；1x1/2x2/2x4 未测 | Linux VM/cgroup v2 三种档位（1 vCPU/1 GiB、2 vCPU/2 GiB、2 vCPU/4 GiB）；MySQL 8.4、API、driver 同档同组；受控无外网负载；真实 Wasm 构建 | 性能/运维负责人 + QA | 每档 `CT_CAPACITY_PROFILE` 断言生效（含祖先/swap 限制核查）；60s+ 容量 P95≤300ms、成功率≥99.9%、无 OOM/崩溃；至少 1 次长时间 soak（如 3600s）SSE/重连/恢复/内存趋势满足阈值并归档原始 JSON/Wasm SHA |
| RG-05 | 生产级备份恢复与运营流程 | 无 Docker 演练本机未跑该脚本；手工等价隔离演练通过；未验证生产 RPO/RTO、备份加密、密钥托管、权限分离、恢复审批 | Linux + Docker daemon + 固定 digest 的 MySQL 8.4 镜像；隔离生产等价备份/恢复环境；独立加密密钥托管；发布变更与回滚审批人 | 运维负责人 + DBA + 安全负责人 | 在隔离环境按脚本/手册完整演练升级、备份、恢复、回滚；RPO/RTO 达标；21 表/数据/附件/学习记录一致；恢复后权限与审计正确；双人复核并留档 |
| RG-06 | 真实辅助技术（AT）与 HIG 验收 | 仅 Chromium 自动化（含家长 200%/44px、焦点用例）；无 NVDA/VoiceOver/TalkBack 真机、Safari/Firefox；逐字段表单错误和 axe 全量未完成 | 真实 Windows/macOS/iOS/Android 设备与读屏；真实管理员/教师/家长/学生（知情同意、虚构数据）；硬件/系统版本清单 | 无障碍负责人 + QA + 用户研究负责人 | 核心流程（登录、学习发布/学生复习、家长看板/问答、绑定/撤销、Twin 运行、Publish 预览/发布错误、积分/提案）键盘可达、焦点可见且不丢失、读屏名称/状态/错误可理解；320px/200%/深色/减少动态/三语通过；无阻断级 AT 问题并留真机记录 |
| RG-07 | 真实教师/家长/学生 UAT 与运营 | 无真实用户样本；仅合成流程与历史说明 | 经同意的真实或高保真用户（至少覆盖教师、家长、学生/班干部），虚构/脱敏数据，伦理同意/数据保护审查；明确支持/升级路径 | 产品负责人 + 用户研究负责人 + 学校试点负责人 | 关键任务完成率/时间/错误与严重度记录；无 P0/P1 可用性/隐私阻断；教师确认审批/试行/采纳与家长问答/学生复习符合校园流程；问题闭环 |
| RG-08 | 独立安全审计/合规（如学校或合同要求） | 本次为独立代码审查/本地验证，不是正式渗透测试或合规认证 | 授权渗透测试范围与窗口、生产类似隔离环境、合规清单 | 安全负责人 + 外部审计方 | 无未修复高危；中危有处置/接受记录；数据保护影响评估/隐私告知/保留删除流程签认 |

## 4. 可条件接受的风险（仅在不影响已上线能力与安全边界时）

1. **单实例部署约束**：当前 `managedServer` drain 释放端口后若允许新实例重叠启动，恢复扫描可能把旧实例在途任务标为 interrupted/VERIFY_IN_MSH；已有单副本文档约束与恢复测试。发布前部署层必须保证停旧启新（或后续引入数据库租约/epoch），不得水平扩容未验证。
2. **rust 模式以 shadow 先行**：rust 模式只验证返回元组结构/距离/顺序，不证明最优完整性；默认 TS，启用 rust 前须在代表性输入 shadow 对比并接入 `campustalk.relay.compute` 观察器/限频告警与运维记录。
3. **rollback 到模板默认基线 v0 例外**：v0 默认规则是模板初始基线，允许作为显式回退目标；存储的非零历史版本必须过当前安全门禁。此产品语义已在测试与文档固定，不视为绕过。
4. **Windows 容量/soak 仅描述性**：本次验证了 IPC 停机的可复现回归；Windows 无 cgroup 配额，不能用于目标档位验收。
5. **提案幂等指纹键顺序**：passthrough 可选对象键重排会导致同 request_id 返回 409 而非重放；不会重复写入，客户端应保持同 payload 或换新 request_id 重试。
6. **旧的已到期但仍为 active 的 FamilyLink 行**：访问在校验当前成员时已被拒；在教师下一次写入/重新入班/停用或手动撤销时清理撤销并审计；无后台定时清理任务。发布前可巡检/批量清理旧脏状态。
7. **P2 残余**：`get_common_mistakes` 表格仍 20 行上限（描述已准确）且无 >20 题夹具；Publish 表单错误未逐字段关联；Twin 可编辑默认中文标题未翻译（属数据）；SECURITY 矩阵/MASTER_PLAN 等文档未全量同步；这些不阻断代码合并，但应在后续版本/文档迭代关闭。

## 5. 真实环境验收缺口执行步骤（可操作）

1. **真实监护核验（RG-01）**：准备试点学校 owner 管理员、教师、至少两名学生与两位家长账号（不得用真实生产数据，使用去标识化/虚构班）。教师通过 `POST /classes/{id}/learning/invite` 发起并线下核验；绑定家长在有效期内在 `/learning/accept` 接受；验证错误家长、旧码、过期码、撤销后、成员停用/到期后重新入班均 403/拒绝，重新邀请+新码接受后恢复；检查 FamilyLink 状态与 `family.revoked` 审计。
2. **真实 MSH/MC（RG-02）**：在隔离测试环境设置 `MSH_BASE_URL`/`MC_BASE_URL`、桥密钥与已核验 `CT_SCOPE`，运行 `node --env-file=.env.test.local --import tsx tests/campus-smoke.ts <受控MSH源码/副本> <受控MC源码/副本>`；再用教师账号执行 v0.7 学习导入：拉取白名单作业→预览（核对 revision/学生数去标识）→更改上游题干/revision 应 409 `SOURCE_CHANGED`→恢复后预览并发布→检查 proof/audit 无学生明细泄漏。保存原始请求/日志（脱敏）与版本 SHA。
3. **真实模型（RG-03）**：使用独立测试项目/预算的模型 Key，仅发送虚构数据；运行提示注入、越权索取其他学生/内部备注/密钥、超时/限流/错误、结构化输出、工具调用循环测试；检查模型请求/日志不含密钥/他人数据，模型不能修改学习核验或绕过审批；记录质量/费用/失败截图并由数据保护负责人签认。
4. **目标资源档位（RG-04）**：分别在 Linux cgroup v2 的 1x1、2x2、2x4 实例中部署 MySQL 8.4、构建 API 与 Wasm（记录 commit、Node/MySQL/Wasm SHA），`node scripts/capacity.mjs --check` 确认 `cpu_quota`/`memory_limit_mib` 精确匹配；`CT_CAPACITY_PROFILE=<档> CT_CAPACITY_SECONDS=60 CT_CAPACITY_CLIENTS=8 node scripts/capacity.mjs`；`CT_CAPACITY_PROFILE=<档> CT_SOAK_STREAMS=8 CT_SOAK_SECONDS=3600 node scripts/soak.mjs`（至少一次）。归档原始 JSON 与硬件 cgroup/进程信息；达标线：容量 P95≤300 ms 且成功率≥99.9%，无 OOM/崩溃/重复终态，soak 长稳阈值经运维批准。
5. **生产恢复（RG-05）**：在受控 Linux 预拉取固定 digest `mysql:8.4`，`bash deploy/rehearse-restore.sh` 直接执行并保存输出；随后在隔离生产等价环境按运维手册演练快照→恢复→校验 21 表/外键/数据/附件/审计→应用读写冒烟→回滚版本；验证 RPO/RTO 与密钥托管。
6. **辅助技术/UAT（RG-06/07）**：按 [PR25_TEST_RESULTS](PR25_TEST_RESULTS.md) 未执行清单，用真实 NVDA/VoiceOver/TalkBack 与 320px/200%/深色/减少动态/zh-CN/zh-TW/en-US 逐流程验收；邀请教师/家长/学生完成绑定、发布反馈、复习、家长问答、Twin 模拟、提案/试行/采纳；记录阻断问题并复核关闭。

## 6. 外部资源清单（负责人需在发布评审中指定到人）

| 资源 | 用途 | 最小要求 |
| --- | --- | --- |
| 试点学校授权与政策 | RG-01/07 | 书面授权、监护核验流程、去标识化/虚构数据、伦理与隐私审查 |
| MSH/MC 隔离实例与账号 | RG-02 | 测试实例/受控副本、有效会话、已核验 `CT_SCOPE`、默认 `MSH_PUBLISH=false` |
| 付费模型测试项目/Key | RG-03 | 独立预算、供应商数据条款确认、禁止真实学生数据未经授权出境 |
| Linux cgroup v2 虚拟机/容器 | RG-04 | 1x1、2x2、2x4 三档，MySQL+API+driver 同组，无外网干扰 |
| Linux + Docker + 固定镜像 | RG-05 | Docker daemon、预拉取并记录 digest 的 `mysql:8.4`、隔离备份/恢复环境 |
| 真机与读屏 | RG-06 | Windows NVDA、Apple VoiceOver、Android TalkBack，Chrome/Safari/Firefox 代表版本 |
| 真实用户与研究人员 | RG-07 | 教师/家长/学生知情同意，覆盖核心任务与异常流程 |
| 安全/合规审计（如要求） | RG-08 | 授权范围、隔离环境、审计方与整改窗口 |

## 7. 最终门禁判定

- **原始 PR #25 `dae99af`：合并 NO-GO、发布 NO-GO。**
- **修复分支 `fix/pr25-security-release-hardening`：代码合并条件 GO**（满足第 2.2 节全部复选框，尤其新提交远端 CI 通过并人工审批）；**正式发布 NO-GO**，直至第 3 节 RG-01 至 RG-08 获得真实证据并由各负责人签认。
