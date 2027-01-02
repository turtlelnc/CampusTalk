# PR #25 修复记录（PR25_FIXES）

- 修复分支：`fix/pr25-security-release-hardening`（基于独立审查分支 `audit/pr25-v070`，基线 PR #25 head `dae99af844a2395f110cf6b39e31730976e6c5900b4a399457ef4b96b1c9bc82`）
- 修复原则：最小必要修改；保留现有产品功能、UI 信息结构、公开 API/架构；不引入新依赖；不删除既有测试；不修改生产环境/真实学校数据；不合并、不发布。
- 兼容性：新增迁移未改；新增 `apps/api/src/learning/revoke.ts` 与 `apps/api/tests/learning-hardening.test.ts`；唯一对外契约变化是 rollback 幂等重放响应中的 `status` 由固定 `active` 放宽为 `active | superseded`（实际状态，旧调用方仍兼容），并已重新生成 OpenAPI。

## 1. 修改文件清单

### 1.1 后端源码

- `apps/api/src/learning/revoke.ts`（新增）：共享 `revokeFamilyLinks`，逐链接撤销 active/invited FamilyLink、清空 tokenHash、revision+1，并为每条链接写 `family.revoked` 审计。
- `apps/api/src/relay/classes.ts`：`addMember` 检测新成员、过期/失效重新激活、设置已过期 untilAt，统一撤销旧家庭绑定；`updateMember` 停用成员复用同一 helper，删除原批量无逐链接审计逻辑。
- `apps/api/src/learning/feed.ts`：活动幂等重放返回当前 `row.revision`，不再返回 `expected_revision+1`。
- `apps/api/src/relay/compute.ts`：Worker 同步构造异常包装为 503 `SERVICE_UNAVAILABLE`；source-mode 仅传 `TEMP`/`TMP` 给 tsx loader，生产编译 worker 仍空环境。
- `apps/api/src/relay/governance-store.ts`：新增 `storedRule()` 读取已持久化规则（先严格 `governedRule`，失败回退旧 `ruleSchema`），用于 `currentRule`/`previousRule`。
- `apps/api/src/relay/proposals.ts`：抽取 `ruleGate` 与导出 `assertProposalEligible`；提案 trial/pending_settlement/adopted 转换使用共享门禁；旧提案候选读取走 `storedRule`。
- `apps/api/src/relay/ledger.ts`：改进分审批 `reviewPoints` 复用 `assertProposalEligible`（pending_settlement 用 pending 模式，adopted 用已采纳归属校验模式），与采纳门禁一致。
- `apps/api/src/relay/twin.ts`：history 用 `storedRule`；rollback 对 `target_version>0` 重新做规则安全校验（v0 默认基线显式例外）；rollback replay 返回真实 `prior.status`；移除未使用导入。
- `apps/api/src/relay/governance.ts`：`diffRules` 用稳定键序比较步骤，消除字段顺序误报。
- `apps/api/src/relay/optimize.ts`：反例 hidden 缺失占位由简体「无」改为语言中性 `—`。
- `apps/api/src/operations-config.ts`：生产数据库用户名检查前安全 `decodeURIComponent`，阻止 `%72oot` 等编码绕过。
- `apps/api/src/tools.ts`：`get_common_mistakes` 描述与返回对齐——结果附带 `knowledge`/`reasons`，描述明确界面最多前 20 题；保留原始混合换行以最小化 diff（仅 4 增 2 删）。
- `apps/api/tests/browser-server.ts`：测试夹具显式设置 `NODE_ENV: "test"`，防止本机 `apps/api/.env` 的 `NODE_ENV=production` 被 Prisma 自动载入后使 live E2E 误按生产 HTTPS 校验失败。

### 1.2 前端源码

- `apps/web/src/learning.css`：`.learning` 加 `grid-template-columns: minmax(0,1fr)` 与子项 `min-width:0`；`.familyBar` 窄屏改 flex 可换行、品牌 `white-space:nowrap` + 不收缩、语言/退出控件顺序排列，40rem 以上恢复 grid；按钮/语言选择框补 44px 最小触控尺寸。
- `apps/web/src/Twin.tsx`：`useEffect` 在 report 提交后聚焦结果；fieldset 改 `aria-busy`，按钮改 `aria-disabled` + 处理函数守卫；结果容器改 `role="region"`；忙碌时忽略编辑器变更与重置。
- `apps/web/src/Learning.tsx`：教师核验按钮改 `aria-disabled` + busy 守卫；核验成功聚焦对应学生步骤标题；阻止核验意见输入框 Enter 隐式提交「正确」；学生提交/提示/复习/已读按钮改 `aria-disabled` 并保留焦点；Binding 弹窗 busy 时禁止关闭。
- `apps/web/src/Publish.tsx`：Provision/Relationships 弹窗 busy 时禁止关闭；Composer 调整 hooks 顺序，表单/预览错误与发布错误自动聚焦对应 alert。
- `apps/web/src/twin-messages.ts`：补齐 7 个默认规则标题、4 个岗位、19 个步骤标签的英文与繁体中文译文（共 30 条）。

### 1.3 测试、契约、脚本、文档

- 新增 `apps/api/tests/learning-hardening.test.ts`（3 个测试）：成员到期/重新入班/停用撤销与续期保留、逐链接审计、重新邀请旧码失效；活动幂等重放当前 revision 且不重复写入/审计；MSH 学习导入完整路径。
- 修改 `apps/api/tests/rust-worker.test.ts`：新增 Worker 构造失败 503、一次 TS 重试、TS 不重试用例。
- 修改 `apps/api/tests/twin-routes.test.ts`：新增 v0.6 旧规则可读且可保存新版本；改进分审批共享门禁；rollback 拒绝不安全旧版本、允许 v0 基线、replay 返回真实 superseded 状态。
- 修改 `apps/api/tests/twin-engine.test.ts`：新增 diff 字段顺序不误报断言。
- 修改 `apps/api/tests/operations.test.ts`：新增 `%72oot` 生产用户名拒绝用例。
- 修改 `apps/web/src/i18n.test.ts`：表驱动断言全部模板标题/岗位/步骤译文非空。
- 修改 `apps/web/e2e/navigation.spec.ts`：双模拟成功后结果 region 聚焦；新增模拟 503 后焦点仍在运行按钮。
- 修改 `apps/web/live/learning.spec.ts`：新增家长端 44px 触控目标、200% 字号无横向溢出、品牌不裁切/不与语言控件重叠的几何断言。
- 修改 `packages/contracts/src/twin.ts` 并重新生成 `packages/contracts/openapi.yaml`（rollback status 枚举）。
- 修改 `scripts/capacity-harness.mjs`：Windows 用 IPC `shutdown` 驱动优雅停机，POSIX 保持 SIGTERM。
- 修改 `scripts/soak.mjs`：纳入重启后 worker 采样到峰值、计算 `restart_samples`、派生中断/隔离/重审阻断计数。
- 新增 `.gitattributes`：`*.sh text eol=lf`，避免 Windows 默认 autocrlf 破坏恢复脚本。
- 文档更新：`docs/aiy/{RELEASE_v0.7.0,STATUS,EVALUATION,DEMO,DISCLOSURE}.md`、`docs/{api,capacity,operations,rust}.md`、`docs/engineering/long-run/{BENCHMARKS,TEST_RESULTS}.md`；新增四份审查文档。

## 2. 缺陷根因、修复与验证摘要

| 编号 | 缺陷根因 | 最小修复 | 新增/更新测试 | 兼容性/剩余风险 |
| --- | --- | --- | --- | --- |
| P0-01-A | `untilAt` 到期只是瞬时过滤；仅 active:false 撤销绑定；再次入班恢复旧 active 链接 | `revokeFamilyLinks` + addMember/updateMember 在失效到有效/立即过期/停用时撤销，逐链接审计 | `learning-hardening.test.ts:121` | 未到期续期保留绑定；重新入班必须新邀请；旧数据中已到期但仍 active 的绑定在下一次教师写入/重新入班时清理；无后台定时清理任务 |
| P0-01-B | 重放分支未读取当前行 revision | 返回锁内 `row.revision` | `learning-hardening.test.ts:187` | 重放响应 revision 变为当前值，客户端可继续操作；无重复写入 |
| P0-01-C | updateMany 只审计 member 计数 | helper 逐链接审计 id/原因/前后 revision | `learning-hardening.test.ts:121` | 链接数量大时审计行增多（每生通常少量家长）；可审计 |
| P0-02-A | v0.6 持久化规则不满足 v0.7 更严 `governedRule`，读路径严格 parse 失败 | `storedRule` 读取回退旧 schema；新写入仍严格 | `twin-routes.test.ts:164` | 旧合法行可见可迁移；非法/损坏 JSON 仍拒绝；候选提案转换仍过安全 review |
| P0-02-B | rollback 直接 appendVersion 未过安全门禁 | `target_version>0` 复用 reviewRule/structure；v0 基线例外 | `twin-routes.test.ts:216` | v0 默认基线例外为产品语义并文档化；旧 unsafe 行被拒 |
| P0-02-C | `reviewPoints` 旧弱门禁与提案采纳门禁分叉 | 共享 `assertProposalEligible`，积分审批同标准 | `twin-routes.test.ts:187` | 既有合法已采纳提案仍可记分（旧测试通过）；成员停用/规则被替换后积分审批 409；更高一致性，可能让历史不合规 pending 提案不能记分（应重走流程） |
| P0-02-D | JSON.stringify 对对象键序敏感 | 稳定递归排序后比较 | `twin-engine.test.ts` | diff 不再误报 verify；纯展示/审计差异 |
| P0-02-E | replay 硬编码 active | 返回真实 prior.status；契约放宽枚举 | `twin-routes.test.ts:216` | 客户端若假设只有 active 需处理 superseded；正常首次 rollback 仍 active |
| P0-02-F | 只比较原始用户名 root | decodeURIComponent 后比较并拒绝非法 | `operations.test.ts` | 生产 root/%编码被拒；开发不变 |
| P0-02-G | createWorker 无 try/catch；tsx 无 TEMP 写缓存 | Failure 503；source 模式传 TEMP/TMP | `rust-worker.test.ts:78`；全量测试无 `apps/api/undefined` | 编译 worker 仍空环境；开发模式暴露的仅是临时目录路径 |
| P1-05-A | 新 MSH 学习路径零自动化覆盖 | 新增本地 MSH HTTP 夹具测试 | `learning-hardening.test.ts:223` | 仅覆盖模拟上游契约；真实 MSH 仍需授权联调 |
| P1-07 | POSIX SIGTERM 在 Windows 强制终止；soak 丢弃重启采样；文档 cgroup 措辞夸大；缺 .gitattributes | IPC shutdown；采样/计数派生；文档校正；.gitattributes | 60s capacity/soak 本地通过；`bash -n` 通过 | Windows 仅描述性；目标档位/Linux cgroup/Docker 脚本未在本机验证 |
| P1-08-A | 网格最小内容宽度扩张 + 家庭栏三列压缩品牌 | CSS 修复 | live E2E 200% 几何通过 | 已覆盖家长页 320px/200%；其他页面极端字号仍需人工/真机验收 |
| P1-08-B | 原生 disabled 抢焦点 + rAF 抢焦点竞态 + generic aria-label | useEffect/aria-disabled/role=region | mock E2E 成功聚焦 + 失败保留焦点 | Learning/Publish 其他异步路径仍有短暂焦点移动；已重点修复核心按钮与错误聚焦 |
| P1-08-C | 翻译表缺 Twin 数据字符串；服务端占位简体 | 补 30 词条；`—` 占位 | i18n 表驱动测试 | 可编辑候选名中的默认中文标题仍为源数据，保存不改写；历史/结果显示已译 |
| P1-08-D | 通用校验横幅、字段无 aria-invalid | 聚焦 alert、防 Enter 误提交默认正确、保留按钮焦点 | live/mock E2E 通过 | **残余 P2**：逐字段错误映射/aria-describedby 未完成；读屏真机未测 |
| P1-08-E/F | 触控尺寸与 modal busy 关闭 | CSS 44px；busy 禁止 close | live E2E 44px；代码审查 | 其他通用组件触控尺寸未被本次普查 |
| P2-A | get_common_mistakes 描述/结果/表格不一致 | 结果附 knowledge/reasons，描述明确前 20 行展示 | 现有 gateway tests | 仍无 >20 题专用夹具；属非阻断遗留 |
| P2-B | 文档陈旧/权限措辞/历史数字混淆/缺失前提 | 事实校正与历史标注 | 静态核对/链接检查 | SECURITY matrix、MASTER_PLAN 等残余文档问题未全改 |

## 3. 未修复/条件接受项

1. 单实例优雅停机与新实例重叠启动的竞争：需部署层保证旧进程退出后再启动新进程，或引入数据库实例租约；当前单副本限制已写入运维文档。
2. rust 模式完备性只能靠 shadow 对比；默认部署无 diagnostics observer/持久审计，切换 rust 前必须按 `docs/rust.md` 做 shadow 并接入观察器。
3. 提案幂等指纹对 `expectedBenefit/risk/evidenceRequirements/rollback` passthrough 键顺序敏感：仅导致重试 409，不产生重复副作用；未改变既有指纹算法以避免破坏已存幂等记录。
4. `get_common_mistakes` 表格仍最多 20 行（描述已如实）；未新增 >20 题 fixture。
5. 真实环境验收全部未做，见 [PR25_RELEASE_GATES](PR25_RELEASE_GATES.md)。

## 4. 验证入口

- 实际命令、计数、耗时、失败与修复记录见 [PR25_TEST_RESULTS](PR25_TEST_RESULTS.md)。
- 合并/发布决策见 [PR25_RELEASE_GATES](PR25_RELEASE_GATES.md)。
