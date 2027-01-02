# PR #25 独立审查报告（PR25_AUDIT）

- 审查日期：2027-01-02
- 审查角色：DeepSeek Harness 独立安全审计 / 架构审查 / QA（全新会话，不沿用 Codex 历史上下文）
- 审查对象：CampusTalk PR #25 `CampusTalk v0.7.0 (build 27010203) · 学习反馈与班级治理`
- PR URL：https://github.com/turtlelnc/CampusTalk/pull/25
- 审查基线：PR head `dae99af844a2395f110cf6b39e31730976e6c5900b4a399457ef4b96b1c9bc82`（分支 `feat/campustalk-v0.7.0`）
- 基线 main：`81a58678fd730ab6ff045f7627de62f6403063bf253ad0668e6a9cfb81e0da45`
- 原始 PR 状态：`OPEN`、`draft=true`、`mergeStateStatus=CLEAN`、无 Review、无评论；相对 main 领先 6 个提交，共 103 个文件变更（+15,122 / -2,919，含 4 张 PNG）。
- 原始 HEAD 外部 CI 元数据：GitHub Actions `CampusTalk CI` run `53275457469`（event `pull_request`）在 `2027-01-02T09:03:18Z` 完成，`verify` 成功。该 CI 不包含本次修复提交；修复分支推送后的新 CI 结果以新 PR 页面为准。

## 1. 审查范围

1. 重新获取 GitHub PR 与提交：`git fetch origin --prune`、`git fetch origin pull/25/head:refs/remotes/origin/pr-25`，并创建本地审查分支 `audit/pr25-v070`；未直接修改 `main`。
2. 阅读了 README/README_zh、package.json、CI 工作流、architecture/api/design/operations/capacity/rust、AIY 文档、long-run 的 CURRENT_STATE/BLOCKERS/TEST_RESULTS/BENCHMARKS/DECISIONS/TASK_QUEUE，以及 `.env.example` 与安全说明。
3. 阅读完整 diff（`git diff --name-status origin/main...origin/pr-25` 共 103 项），并逐项审查以下高风险代码：
   - 学习与监护：`apps/api/src/learning/{boundary,feed,once,loop}.ts`、`apps/api/src/learning/revoke.ts`（修复新增）、`apps/api/src/http/learning.ts`、`packages/contracts/src/learning.ts`、`apps/api/tests/learning.test.ts`。
   - 班务/治理/积分/审批：`apps/api/src/relay/{access,classes,governance,governance-store,ledger,optimize,proposals,rule-store,trials,twin,twin-engine,compute,compute-worker,rust,verification,service}.ts`、`apps/api/src/operations.ts`、`apps/api/src/operations-config.ts`、`apps/api/src/server.ts`、`apps/api/src/app.ts`、`apps/api/src/tools.ts`、`apps/api/src/campus.ts`。
   - 数据库与恢复：`apps/api/prisma/schema.prisma`、`apps/api/prisma/migrations/202701020715_learning/migration.sql` 及历史迁移、`deploy/rehearse-restore.sh`。
   - Rust/Wasm：`rust/relay-compute/src/lib.rs`、`rust-toolchain.toml`、`Cargo.toml`、Rust/TS 对照测试。
   - Web 与可访问性：`apps/web/src/{Learning,Publish,Twin,TwinEditor,TwinResults,GovernanceHistory,Campus}.tsx`、`learning.css`、`twin.css`、`twin-messages.ts`、`i18n.ts`、`apps/web/e2e/navigation.spec.ts`、`apps/web/live/learning.spec.ts`、`mock/server.ts`。
   - 容量/运维/性能：`scripts/{bench-rust,capacity,capacity-harness,soak}.mjs`、`docs/{capacity,operations,rust}.md`、`docs/engineering/long-run/BENCHMARKS.md`。
   - 文档/集成：AIY 文档、运维手册、API 文档、MSH/MC 适配器定义与既有测试、OpenAPI 生成文件。
4. 六个并行只读审查子任务分别负责学习安全、事务/迁移、Twin/Rust、容量/恢复、Web/HIG、文档/MSH-MC；主审复核了每个发现，修复后统一运行集成测试。
5. **没有把历史报告当作已验证事实**：155 API / 15 Web / 25 Mock E2E / 5 Live E2E / Rust 3 / 容量与恢复数字均重新检查或重跑；重跑结果见 [PR25_TEST_RESULTS](PR25_TEST_RESULTS.md)。

## 2. 风险分级结论

### P0-01 监护关系与跨租户隔离

- **是否真实存在越权/跨租户读取**：未发现可直接利用的 P0 级越权、IDOR、父/学生跨租户读取或邀请码重放。`audience()` 每次请求重新校验用户、学校、班级成员与 active FamilyLink；教师仅限本校本班教职；学生仅返回自己的收件；家长必须提供已绑定孩子的 `childId`；邀请码为 128-bit 随机、HMAC 存储、30 分钟、按账号单次接受，并与班级行锁串行化。
- **确认存在的真实缺陷**：
  - **P0-01-A（高危/条件阻断，已修复）**：`untilAt` 到期不会持久撤销 `FamilyLink`，教师通过 `addMember` 将同一学生重新加入（或批量设置过期时间）后，旧家长绑定自动恢复，无需新邀请/家长接受。证据（基线）：`apps/api/src/relay/classes.ts:105-114`（upsert 直接恢复 active）、`:136-142`（仅 `active:false` 撤销）、`apps/api/src/learning/boundary.ts:45-51,322-337`（到期期间仅临时拒绝）。修复：`apps/api/src/learning/revoke.ts:5` 逐链接撤销并审计；`apps/api/src/relay/classes.ts:96,156` 在成员到期/重新激活/停用时撤销旧绑定。回归：`apps/api/tests/learning-hardening.test.ts:121`。
  - **P0-01-B（低/中，已修复）**：学习活动幂等重放返回 `input.expected_revision + 1` 而非数据库当前 revision，跨其他成功操作重放会返回过期 revision。证据（基线）：`apps/api/src/learning/feed.ts:211-214`。修复：`feed.ts:213-214` 返回班级锁内读到的 `row.revision`。回归：`learning-hardening.test.ts:187`（重放不重复审计/写入）。
  - **P0-01-C（低/中，已修复）**：成员停用批量撤销只写一条以 member 为 target 的审计，无法定位具体 FamilyLink/版本。修复：`revokeFamilyLinks` 逐链接写 `family.revoked`（含 classId/studentId/reason/previousRevision/revision）；回归同上。
- **未证实/已接受**：并发降权窗口（远程 MSH 调用期间教师被撤销只会影响只读预览，发布在事务锁内重新验证；未发现可利用发布路径）；限流共享配额；教师可区分同校家长账号是否存在（无孩子数据）。

### P0-02 事务一致性、幂等与审计

- **发布/更正/学习收件**：`writeClass` 班级行锁 + `creation()` 去重 + 事件内容不可变 + supersede 条件更新，发布事件/收件/审计同事务；并发重放测试通过。未发现重复收件或部分发布。
- **确认存在的真实缺陷**：
  - **P0-02-A（高/合并阻断，已修复）**：v0.6 已存 `WorkflowRule` 只按旧 `ruleSchema` 校验，新 `governedRule` 增加标题/角色/时长/步骤等更严限制；升级后 `currentRule`、`previousRule`、`/rules/history`、`/twin`、rollback、再次保存会读旧行抛 ZodError→422，活跃规则可能被卡死。证据：`apps/api/src/relay/governance-store.ts:16-30`、`apps/api/src/relay/twin.ts:50,73`、`apps/api/src/relay/proposals.ts:144`（均为基线）。修复：`storedRule()` 读取回退（先严格解析，失败则用旧 `ruleSchema`；新写入仍强制 `governedRule`）见 `governance-store.ts:12`；旧提案候选转换同样走 `storedRule`。回归：`apps/api/tests/twin-routes.test.ts:164`（长标题、空白角色、2000 分钟旧规则可读、可继续保存新版本）。
  - **P0-02-B（中，已修复）**：rollback 不重新校验目标规则，任意历史 superseded 行（含不合格规则）可直接生效。修复：`apps/api/src/relay/twin.ts:76` 对 `target_version > 0` 复用规则安全门禁（equipment 用 `reviewRule`，其他模板用 `structure`）；`target_version=0` 作为模板默认基线显式例外并在文档/测试固定。回归：`twin-routes.test.ts:216`。
  - **P0-02-C（中高，已修复）**：改进分审批 `ledger.ts` 的旧弱门禁与提案采纳门禁分叉，可出现成员停用/规则变更后仍能审批改进分。修复：抽取共享 `assertProposalEligible`（`apps/api/src/relay/proposals.ts:12,41`），提案转换与 `apps/api/src/relay/ledger.ts:128` 共用同一规则/有效性/独立性/证据/在岗名单门禁；回归：`twin-routes.test.ts:187`（停用试行成员后审批 409 `INACTIVE_MEMBER`，恢复后可审批）。
  - **P0-02-D（低，已修复）**：`diffRules` 用 `JSON.stringify` 比较步骤，Zod 解析后的字段顺序与模板字面量不同，未修改也会误报 `changed:["verify"]`。修复：`apps/api/src/relay/governance.ts:25,35` 稳定键序比较；回归：`apps/api/tests/twin-engine.test.ts` 断言 `diffRules(base, governedRule.parse(base)).changed` 为空。
  - **P0-02-E（低，已修复）**：rollback 幂等重放硬编码 `status:"active"`，旧版本后来被 supersede 时返回与 DB 矛盾。修复：`apps/api/src/relay/twin.ts:68` 返回实际 `prior.status`；`packages/contracts/src/twin.ts` 响应状态改为 `active | superseded` 并重新生成 OpenAPI；回归：`twin-routes.test.ts:216`。
  - **P0-02-F（低/条件，已修复）**：生产配置只比较 `database.username !== root`，`%72oot` 这类百分号编码可绕过。修复：`apps/api/src/operations-config.ts:71` 先安全 `decodeURIComponent` 再判断并拒绝空/非法值；回归：`apps/api/tests/operations.test.ts` 增加 `%72oot` 用例。
  - **P0-02-G（低/中，已修复）**：Worker 构造同步抛错会返回 500 并触发无意义 TS 重试，违背文档的 503 降级承诺；同时 source-mode tsx loader 在空环境下把缓存写入 `apps/api/undefined/` 污染工作区。修复：`apps/api/src/relay/compute.ts:20-40` 捕获构造异常为 `Failure(503, SERVICE_UNAVAILABLE)`，source 模式仅给 loader 传 `TEMP`/`TMP`，编译模式仍空环境。回归：`apps/api/tests/rust-worker.test.ts:78`（构造失败 503、最多一次 TS 重试、TS 不重试）；最终全量测试后不再出现 `apps/api/undefined/`。
- **未确认/残余**：优雅停机一开始释放监听端口，若部署允许旧实例 drain 期间新实例绑定同端口，可能触发恢复扫描与新实例竞争；当前文档声明单副本，列为条件接受风险（见 RELEASE_GATES）。`creation()` 指纹对 passthrough 对象键顺序敏感只造成重试 409、不重复副作用，列为残余低风险。

### P0-03 AI 安全与数据保护

- 家长 `POST /classes/{id}/learning/ask` 为服务端确定性意图/范围投影，不调用模型；学生 AI 复习按钮只把主题写入可编辑草稿文本框（live E2E 断言不出现原题/学生姓名/内部备注），模型输出不能修改学习核验；`get_my_learning_plan` 仅学生本人权限、经 `audience()` 复核且只返回进度字段；发布/预览/管理路由均不向模型发送答案或监护关系。未发现新增的模型数据越权或密钥泄漏。
- 真实付费模型未接入/未验证：提示注入鲁棒性、模型质量、超时/限额、供应商数据条款与真实数据授权仍是发布阻断缺口（不计为已验证）。

### P0-04 数据库迁移与恢复

- 迁移 `202701020715_learning` 仅新增 `FamilyLink`、`LearningEvent`、`LearningRecipient` 三表及 3 个外键/唯一索引，不改旧表；旧应用可忽略新表，回退应用不需删表。未发现数据丢失路径。
- 本地隔离演练（无 Docker）：四迁移在全新库成功；先应用 v0.6 三个迁移并写入旧行，再应用 v0.7 迁移，旧行保留且新表可写；全新库源/恢复 dump 经 MySQL 重复列字符集声明归一化后 SHA-256 完全一致（21 表，二进制附件 `00FF1234`、学习收件、积分、审计保留）；孤儿外键 1452 与重复收件 1062 被拒绝。
- `deploy/rehearse-restore.sh` 的 Git blob 为 LF，`bash -n` 通过；但当前 Windows 无 Docker，**未直接执行该 bash 脚本**（手动等价演练见上）。仓库缺 `.gitattributes`，默认 autocrlf 会把脚本检出为 CRLF 导致 bash 语法错误；已新增 `.gitattributes`（`*.sh text eol=lf`）。迁移非幂等（Prisma 由 `_prisma_migrations` 保证一次），不是缺陷但运维必须走 `prisma migrate deploy`，禁止重复手工执行 SQL。

### P1-05 MSH / MC 集成

- 真实定义：**MSH = MES-Homework**（作业系统），**MC = MES-MoralScore**（德育分系统）；两者是独立外部系统，不是模型/协议缩写猜测。`connect()` 每次请求 `/api/me` 核对外部用户、学校、角色；MSH 只接受非校管理员 teacher，MC 只接受 DUTY_TEACHER/MORAL_AFFAIRS；班/作业/学生按已核验映射白名单限定。MSH 发布仍默认关闭（`MSH_PUBLISH=false`），MC 工具只读。
- **确认缺口（P1，已补自动化）**：v0.7 新增的 MSH 学习导入路径原本没有任何自动化测试（`learning.test.ts` 仅 manual 来源），也无 v0.7 真实上游联调记录。新增 `apps/api/tests/learning-hardening.test.ts:223`：本地模拟 MSH 上游，覆盖作业列表白名单、详情元数据导入不泄漏 `studentDetails`、非白名单 403、学生/家长 403、无已复核数据 409、revision/题干变更 409 `SOURCE_CHANGED`、预览重放与带证明发布。
- **未验证**：真实 MSH/MC 环境联调、真实学校监护核验与真实上游变更仍为发布阻断；自动化模拟不能替代。

### P1-06 CampusTwin / Rust / Wasm

- TS/Rust 排序语义经源码核对和测试（独立 oracle、随机/Unicode/最大维度/越界）一致；Wasm 缺失、ABI 错、trap、非法结果均回退 TS；worker 队列上限 8、5s 超时、单次 TS 重试、128 MiB old-gen 限制、15s 空闲回收；twin 为纯读事务，不写任务/积分/规则/提案/审计，不能自动成为真实决策。
- 已修复：Worker 构造异常 503（P0-02-G）、legacy 规则读取、回滚安全门禁/状态重放、diff 字段顺序误报、rollback 回放状态、`get_common_mistakes` 描述/统计一致性。
- 残余风险（不阻断代码合并，阻断直接切 rust 模式）：rust 模式只校验返回元组合法/有序/距离，无法发现受信 Wasm 构建的合法漏选，必须先 shadow 对比；shadow/mismatch/trap 仅进程内 diagnostics channel，默认部署无订阅者/持久指标（需按 docs/rust.md 接入观察器）；固定顺序小样本单次 bench 仅描述性。

### P1-07 性能与资源档位

- 项目档位：`1x1`（1 vCPU/1 GiB）、`2x2`（2 vCPU/2 GiB）、`2x4`（2 vCPU/4 GiB），Linux cgroup v2 下由 `CT_CAPACITY_PROFILE` 校验。历史 Cloud 记录称 2 CPU/8 GiB，但 BLOCKERS 同时说明该宿主无可强制执行 cgroup 配额；已在 BENCHMARKS 明确为共享 Cloud 宿主观测值，避免误称 cgroup 配额。
- 本地 Windows 开发宿主（i5-13500H，16 逻辑 CPU/16,123 MiB，cgroup 全 null）**未限定档位**：60s 合成环回 40,416 请求 / 0 失败 / P50 11.89 / P95 19.95 / P99 24.87 ms / 673.47 req/s；峰值 API RSS 407,516 KiB、MySQL 全局连接峰值 6。该结果仅说明开发机上的合成回归，不证明目标档位。
- soak（60 tick×8 流）交付 480 有序事件、118 重连、排空 349 ms、重启 1,358/1,379 ms、4 interrupted、2 quarantined、4 blocked reapprovals、receipt 保留、过期游标 410、0 重复终态；修复 Windows 下依赖 POSIX SIGTERM 导致无法优雅停止的问题（IPC shutdown，Linux 保持 SIGTERM），并让 soak 包含重启后 worker 采样/派生恢复计数。
- Rust bench：Wasm 19,739 字节，dense 排名 P95 TS 47.56 ms vs Wasm 0.75 ms；默认场景差异小且受顺序/冷启动影响，仅描述性。
- 恢复脚本前提（Linux/bash/Docker/本地 `mysql:8.4` 镜像）已补入 capacity.md；Windows 直接运行恢复脚本不在支持范围。

### P1-08 Apple HIG 与可访问性

- **P1-08-A（高，已修复）**：家长端 `.learning` 网格无列约束、`.familyBar` 固定三列压缩品牌，英文/125%/200% 下品牌竖排/压叠并产生横向滚动。修复：`apps/web/src/learning.css:3` `minmax(0,1fr)` + 子项 `min-width:0`，`learning.css:14-42` 窄屏 flex 换行/品牌不换行、桌面恢复 grid；触控目标 44px（`:58-59`）。回归：`apps/web/live/learning.spec.ts` 新增 320px、en-US、200% 字号下 `main.scrollWidth<=clientWidth`、品牌不溢出、品牌与语言控件不重叠及 44px 目标断言，最终 live E2E 通过。
- **P1-08-B（中高，已修复）**：Twin 异步时用原生 `disabled` 禁用 fieldset/按钮导致焦点掉到 body；成功后用 `requestAnimationFrame` 抢焦点存在竞态；结果容器是 generic div 上的无效 aria-label；失败分支不恢复焦点。修复：`apps/web/src/Twin.tsx:37` `useEffect` 在提交后确定性聚焦，`:65` `aria-busy` 替代 fieldset 禁用，`:70,75-76,91` 用 `aria-disabled` + 守卫保留焦点，`:87` `role="region"` 包装；Edit 期间忙碌忽略输入变更。回归：mock E2E 新增失败模拟后焦点仍在运行按钮测试（27 项全部通过），原用例新增结果 region 聚焦断言。
- **P1-08-C（中，已修复）**：Twin 英文/繁中缺少 7 个默认规则标题、4 个岗位、19 个步骤标签译文；反例 hidden 中硬编码简体「无」。修复：`apps/web/src/twin-messages.ts:195` 补 30 个词条；`apps/api/src/relay/optimize.ts:81` 缺失标记改为语言中性 `—`；`apps/web/src/i18n.test.ts` 表驱动断言所有模板 title/defaultRule.title/role/step label 有非空译文。仍存：可编辑候选规则名中的默认中文标题属于服务端数据，未在输入框翻译（避免保存英文数据）；历史/结果显示已走译文。
- **P1-08-D（中，部分修复，残余 P2）**：Publish 表单校验仍是通用错误横幅，未逐字段映射 `aria-invalid`/`aria-describedby`。本次已把 alert 加 `tabIndex=-1` 并在 validation/preview/reload/publish 错误时程序聚焦（`Publish.tsx:357-366,668`）；Twin/Learning 移除忙碌原生禁用并用 `aria-disabled` + 守卫，Learning 教师核验成功后聚焦学生步骤标题、阻止核验备注输入框 Enter 隐式提交默认「正确」（`Learning.tsx:532,544,560,680`）。**逐字段错误定位与完整表单错误关联尚未实现**，列为非阻断 P2 改进。
- **P1-08-E（低，已修复）**：家长顶栏语言选择框高度 34px、图标退出按钮宽 36.5px 低于项目自身 44px 目标；已用 CSS 修正并由 live E2E 断言 >=44。
- **P1-08-F（低，已修复）**：Provision/Relationships/Binding 忙碌期间可按 Esc/关闭卸载，丢失错误反馈；改为 busy 时阻止 `close()`（`Publish.tsx:39,105`、`Learning.tsx:265` 附近）。
- **未验证**：真实读屏（NVDA/VoiceOver/TalkBack）、真实触屏/Apple 设备、200% 全页面/全部功能、简体/繁体/英文全量本地化人工审校；不宣称完整 WCAG/HIG 认证。

### P2 文档、体验与工程质量

- **P2-A（已修复/部分）**：`get_common_mistakes` 描述称返回全部错题并附知识点/错因，实际 `result.top` 仅题号/人数且表格固定截前 20；已让结果附带班级知识点与错因、描述明确「全部题号/人数摘要 + 界面最多前 20 题」（`apps/api/src/tools.ts:147,658`），未改变现有 20 行表格上限；缺少 >20 题自动化夹具（现有 fixture 仅 3 题），列为残余测试缺口。
- **P2-B（已修复）**：docs 中 owner 权限措辞、PARENT 角色/新表运维说明、历史 v0.5 数字与当前版本混淆、容量前提、BENCHMARKS cgroup 口径、TEST_RESULTS/STATUS 最终 CI 与独立审查记录，已按事实更新；README 的「所有测试/审查数字在 STATUS」现由 STATUS v0.7 段与四份审查文档支撑。
- **P2-C（残余，不阻断）**：`docs/aiy/SECURITY.md` 权限矩阵仍主要覆盖 v0.5/v0.6 Relay，未补 PARENT/学习域（顶层 SECURITY.md 已补规则）；`MASTER_PLAN.md` 把可选 Rust 放在 0.8 与 CHANGELOG 不一致；`docs/aiy/RELEASE_v0.7.0.md` 仍为候选说明（预期）；提案幂等指纹对透传对象键顺序敏感；`apps/web` 真实辅助技术、真机与 UAT 未验收。

## 3. 审查过的正面控制与证据

- 学习权限：`boundary.ts` `audience/teacher/familyWrite`、`feed.ts` `recipient/project`、`once.ts` preview HMAC 与发布事务；反向测试覆盖外校、其他家长、其他学生、过期/撤销、旧码、非白名单 MSH 作业、无复核数据、源变更。
- 事务/幂等：`writeClass` 的 ClassRoom 行锁、`creation()` 的 Document.dedupe 唯一约束、`expected_revision` 条件更新、`appendVersion` 版本唯一与提案状态机、积分账本只追加与业务键；并发发布/重放/审批测试通过。
- 回退/恢复：server 启动配置校验（生产 HTTPS/密钥分离/非 root 含编码）、readiness 共享超时探针、managedServer drain、restart recovery 标记不确定写入且永不自动重试、soak 验证。
- Rust/TS：`rust.ts` 精确标签映射与边界校验、`lib.rs` bitset/上界/稳定 tie-break、worker 隔离与有界队列、shadow 对比；Rust 3 项单测 + 155→163 API 测试（`RELAY_REQUIRE_WASM=1`）通过。
- 前端：semantic tokens 对比度推算（浅/深色均达标，未用外部 axe 复跑）、reduced-motion 降级、Modal 原生 `<dialog>` 焦点约束、结果表格仍可读；最终 27 mock + 5 live Chromium 用例通过。

## 4. 最终审计结论

在原始 PR #25 head `dae99af` 上确认存在可升级兼容性阻断（旧规则读取失败）、条件性监护撤销语义缺口、改进分门禁分叉、回滚安全门禁缺口、若干幂等/审计/状态一致性缺陷及两个 P1 前端破版/焦点问题。本次修复分支已逐项修复并补充回归；**原始 PR 不可原样合并**，修复提交需按 [PR25_FIXES](PR25_FIXES.md) 集成并在新 HEAD 上重跑 CI。产品正式发布仍因真实环境缺口为 **NO-GO**，详见 [PR25_RELEASE_GATES](PR25_RELEASE_GATES.md)。
