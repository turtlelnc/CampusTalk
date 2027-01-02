# PR #25 测试结果（PR25_TEST_RESULTS）

- 执行日期：2027-01-02（Asia/Shanghai）
- 基线提交：PR #25 head `dae99af844a2395f110cf6b39e31730976e6c5900b4a399457ef4b96b1c9bc82`；基线 main `81a5867`。
- 修复分支：`fix/pr25-security-release-hardening`；本次记录均为该分支工作树在提交前的本地实测，修复提交 SHA 以最终 Git/PR 交付为准。
- 结论摘要：本地可执行范围内全部通过；**未执行的测试/真实环境项在文末明确列出，不能视为已验证**。

## 1. 测试环境

| 项 | 实测值 |
| --- | --- |
| 主机 | Windows 11 x64（`win32 10.0.26300`），13th Gen Intel Core i5-13500H，16 逻辑 CPU，16,123 MiB 可见内存 |
| Node.js | v24.22.3（便携版解压到 `C:\ct-audit\node24\node-v24.22.3-win-x64`；系统默认 Node 26.14.0 未用于项目测试） |
| pnpm | 10.34.10（found via `C:\Users\吴桥生\AppData\Roaming\npm\pnpm.cmd`；`C:\Program Files\nodejs\pnpm` shim 的 corepack 模块缺失，未使用） |
| 包安装 | `pnpm install --frozen-lockfile`：lockfile 最新，already up to date，未修改锁文件/未新增依赖 |
| 数据库 | MySQL 8.4.0（原 `%LOCALAPPDATA%\mysql84` 便携二进制复制到 ASCII 路径 `C:\ct-audit\mysql84`，使用另初始化的全新数据目录 `C:\ct-audit\mysql\data`，仅监听 `127.0.0.1:3316`，专用测试库 `campustalk_test`；未触碰旧 `campustalk` 数据目录） |
| Prisma | Client 6.19.2，已重新 `pnpm generate`；四迁移在全新测试库 `prisma migrate deploy` 成功 |
| Rust | rustup 1.101.0（`x86_64-pc-windows-msvc`，minimal + rustfmt + clippy + `wasm32-unknown-unknown`）；安装到用户目录 `C:\Users\吴桥生\.rustup`/`.cargo` |
| 浏览器 | Playwright 1.66.1，Chromium 1260（原缓存 chromium-1248 不匹配，已执行 `pnpm --filter @campustalk/web exec playwright install chromium` 安装到用户缓存） |
| Docker / cgroup v2 | **不可用**：本机无 Docker/Mysqld 服务；Windows 无 `/sys/fs/cgroup`，容量脚本 `hardware.cpu_quota/memory_limit_mib` 均为 `null` |
| 环境文件 | 测试通过显式进程环境变量注入一次性测试密钥与 `DATABASE_URL=mysql://root@127.0.0.1:3316/campustalk_test`；未读取/提交任何真实学校、家长、学生或第三方密钥。仓库原有未跟踪 `prompt.md` 保持不动、未纳入提交。 |

环境搭建取舍记录：原中文用户名路径的 MySQL 启动出现子进程命令行截断，改用 ASCII 路径副本后正常；这是本机环境问题，不涉及仓库代码修改。

## 2. 基线与最终自动化结果

| 阶段/命令 | 结果 | 说明 |
| --- | --- | --- |
| 基线 `pnpm generate` + `pnpm migrate` | 通过 | 全新 `campustalk_test` 上四迁移全部应用 |
| 基线 `pnpm contract` | 通过 | 无内容漂移（工作区 hash 与 index 相同）；修复后因契约枚举变更重新生成并提交 OpenAPI |
| 基线 `pnpm typecheck`、`pnpm build` | 通过 | API tsc、web vite 构建成功 |
| 基线 `pnpm test`（WASM 未就绪） | API 151 passed / 4 skipped（155）；Web 15 passed | 4 skipped 为需 Wasm 的跨语言用例 |
| 基线构建 Wasm 后 `RELAY_REQUIRE_WASM=1 pnpm --filter @campustalk/api test` | **18 文件 / 155 测试全部通过** | 同时复现历史 155 数字；无 skipped |
| 基线 Rust：`cargo fmt --all -- --check`、`cargo clippy --locked --all-targets --all-features -- -D warnings`、`cargo clippy --locked --target wasm32-unknown-unknown --all-features -- -D warnings`、`cargo test --locked --workspace`、`cargo build --locked --offline --release --target wasm32-unknown-unknown` | 全部通过；单元测试 **3 passed**；Wasm 19,739 字节 | 最终复跑同样全部通过；Wasm SHA-256 `A9D7892858CACC38D7F9062C0EA53DA69F46A3707E05523BDB769F63797B9262` |
| 基线 `pnpm e2e` | 首次环境失败（缺 Chromium 1260），安装浏览器后 **26 passed（56.7s）** | 见第 4 节失败记录 |
| 基线 `pnpm e2e:live` | 首次失败（`SERVICE_UNAVAILABLE`），修复测试夹具后 **5 passed（40.1s）** | 根因/修复见第 4 节；最终重跑仍 5 passed（40.6s） |
| 修复后 `pnpm contract`、`pnpm lint`、`pnpm typecheck` | 全部通过 | lint：API **0 errors / 44 warnings / 303 infos**（Biome 非阻断诊断，历史基线已有）；web 无问题 |
| 修复后 `RELAY_REQUIRE_WASM=1 pnpm test`（18:44:14 起约 23s API） | **API 19 文件 / 163 测试全部通过；Web 3 文件 / 16 测试全部通过** | 新增 8 个 API 测试 + 1 个 Web 表驱动 i18n 测试；0 skipped |
| 修复后 `pnpm build` | 通过 | API tsc + web vite；入口 485.31 kB（161.51 gzip），Learning 29.33 kB（9.86 gzip），Relay 68.52 kB（20.54 gzip） |
| 修复后 `pnpm e2e`（单独运行） | **27 passed（54.5s）** | 新增「失败模拟保留焦点」；原 Twin 用例新增结果 region 聚焦断言 |
| 修复后 `pnpm e2e:live`（单独运行） | **5 passed（40.6s）** | learning 用例覆盖 320px/200% 字号几何/44px 触控目标；其余 duties/roster/trials/twin 通过 |
| 修复后 `pnpm audit --audit-level high` | **No known vulnerabilities found** | 按仓库脚本/命令执行，未新增依赖 |
| Rust 最终复跑 | fmt/clippy（native+wasm）/3 单测/离线 build 全部通过 | 命令同上 |

新增/变更测试文件：`apps/api/tests/learning-hardening.test.ts`（3 个新测试）、`rust-worker.test.ts`（+1）、`twin-routes.test.ts`（+2）、`twin-engine.test.ts`（+断言）、`operations.test.ts`（+表驱动行）、`apps/web/src/i18n.test.ts`（+1 表驱动）、`apps/web/e2e/navigation.spec.ts`（+1）、`apps/web/live/learning.spec.ts`（+几何断言）。未删除任何既有测试，未修改既有断言以掩盖回归。

## 3. 性能、容量与恢复实测

### 3.1 环境探测 `node scripts/capacity.mjs --check`

`{"node":"v24.22.3","source":"compiled","os":"win32 10.0.26300 x64","processor":"13th Gen Intel(R) Core(TM) i5-13500H","logical_cpus":16,"visible_memory_mib":16123,"cgroup_cpu_max":null,"cgroup_memory_max":null,"cpu_quota":null,"memory_limit_mib":null}`，退出码 0。**未通过任何目标档位断言**（未设置 `CT_CAPACITY_PROFILE`，且无 cgroup v2）。

### 3.2 60 秒合成 API 容量（未限定资源的 Windows 开发宿主）

- 命令：`CT_CAPACITY_SECONDS=60 CT_CAPACITY_CLIENTS=8 node scripts/capacity.mjs`（在 `pnpm build` 后单独运行，无其他基准并行）。
- 结果：fixture 30 用户/1 班/60 班务/500 任务（2 KiB detail）；**40,416 请求，0 失败，success_rate 1.0**；吞吐 **673.47 req/s**；elapsed 60,011.98 ms；P50 **11.89 ms**、P95 **19.95 ms**、P99 **24.87 ms**；全部 6 路由 meets_target=true；`process_cpu_ms` 191,546；`process_cpu_percent_one_core` 319.18；RSS 起始 118,012 KiB、结束 404,976 KiB、峰值 407,516 KiB；HTTP 连接峰值 16；MySQL 全局连接峰值 6。
- 解释：这是高配开发机 + 本地 MySQL 的合成环回结果，**不能**当作 1 vCPU/1 GiB、2 vCPU/2 GiB、2 vCPU/4 GiB 服务器结果；历史 Cloud 14,219 请求 / P95 67.37 ms 未被本次重跑复现（仅见原始自述）。

### 3.3 60 秒 SSE/重启恢复 soak（Windows IPC 停机）

- 命令：`CT_SOAK_STREAMS=8 CT_SOAK_SECONDS=60 node scripts/soak.mjs`。
- 结果：`delivered=480`、`reconnects=118`、`elapsed_ms=60290`、`graceful_drain_ms=349`、`restart_ms=[1358,1379]`、`restart_samples=2`；`recovery: interrupted=4, quarantined=2, blocked_reapprovals=4, receipt_preserved=true, expired_cursor_410=true, duplicate_terminal_events=0`；RSS start/end/peak 104,512/105,604/118,264 KiB；peak_http_connections=8；peak_mysql_global_connections=6。
- 说明：为在 Windows 复现，修复了 `capacity-harness.mjs` 的 IPC 优雅停机（Linux 仍 SIGTERM）；soak 报告现将两次重启 worker 采样并入峰值/独立 `restart_samples`。60 tick 为短时恢复回归，不代表长期稳定性或无内存泄漏。

### 3.4 Rust/TS 排名基准（单独运行）

`node scripts/bench-rust.mjs` 退出码 0：Wasm 19,739 字节；冷启动 `import_ms=228.76`，`wasm_load_ms=4.99`，`first_worker_ts_ms=247.53`，`first_worker_shadow_ms=9.75`；峰值 RSS 281,432 KiB。

| 数据集 | 样本 | TS rank P95 | Wasm rank（含桥接）P95 | TS worker P95 | Shadow worker P95 | Rust worker P95 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| default（181 场景/12 对） | 100 | 0.0355 ms | 0.0844 ms | 3.6572 ms | 4.9145 ms | 3.8478 ms |
| dense（400 场景/40,000 对） | 50 | 47.5623 ms | 0.7492 ms | 61.3428 ms | 64.5858 ms | 11.546 ms |

固定顺序、仅 5 次预热、单进程/单次运行的共享宿主结果仅作描述；不宣称统计显著收益或生产容量。

### 3.5 隔离数据库升级与恢复演练（无 Docker 的等价手工演练）

因本机无 Docker，`deploy/rehearse-restore.sh` 未直接执行；已执行 `bash -n`（从 Git HEAD LF blob 管道输入）退出 0，并按脚本语义在 `127.0.0.1:3316` 隔离 MySQL 上执行等价演练（脚本见 `C:\ct-audit\restore-rehearsal.mjs`，未提交到仓库）：

- 新建 `ct_rehearsal_src`、`ct_rehearsal_dst`、`ct_rehearsal_upgrade` 三个独立数据库；在 src 应用 4 个迁移 SQL 并写入脚本同款 fixture（教师/班级/任务/附件 0x00FF1234/TaskEvent/Audit/PointLedger/LearningEvent/LearningRecipient）。
- 导出源 dump，恢复到全新 dst，再导出恢复后 dump：原始 dump SHA-256 不同（MySQL 重排冗余列级字符集声明，预期），按脚本相同归一化规则后 **SHA-256 均为 `e81ddebe75706dc820666d7be066f2422f2114137903e233f82197686038d08f`**，完全一致。
- 源/恢复库表数量均为 **21**；恢复后事件 1/附件 `00FF1234`、LearningRecipient 1、PointLedger 1、Audit 1。
- 负向约束：插入不存在 eventId 的孤儿 LearningRecipient 被 InnoDB 外键拒绝（MySQL 1452）；重复 `(eventId,studentId)` 被唯一索引拒绝（1062）。
- 升级演练：在 upgrade 库仅应用前 3 个（v0.6）迁移并写入旧 User/ClassRoom；再应用 v0.7 `202701020715_learning` 后旧 ClassRoom 行仍为 1、总表数 21；向新 FamilyLink 插入成功，证明追加迁移不破坏旧数据且新表可写。
- **未执行**：`deploy/rehearse-restore.sh` 本身的 Docker 双容器流程（需 Linux + Docker daemon + 本地 `mysql:8.4` 镜像）、生产级备份恢复与恢复时间目标演练。

## 4. 失败记录与处置（如实保留）

| 失败/阻塞 | 发生阶段 | 原因 | 处置/结果 |
| --- | --- | --- | --- |
| `pnpm --version` 报找不到 corepack pnpm 模块 | 环境探测 | `C:\Program Files\nodejs\pnpm.ps1` 指向缺失 corepack 模块 | 使用 Node 24 便携路径 + 用户 npm 全局安装的 pnpm 10.34.10；不改系统 |
| MySQL 原中文路径启动子进程截断 | 环境探测 | Windows 命令行/路径非 ASCII 兼容性 | 复制便携 MySQL 到 `C:\ct-audit\mysql84` 并用新 datadir；原 `campustalk` 未触碰 |
| 26 个 mock E2E 全部失败 | 首次 `pnpm e2e` | 缓存仅 chromium-1248，Playwright 1.66.1 需要 chromium_headless_shell-1260 | 执行 `playwright install chromium`（316 MiB 下载）后 26 passed |
| live E2E API 启动 `Failure SERVICE_UNAVAILABLE`（app.ts:46） | 首次 `pnpm e2e:live` | 本机未跟踪的 `apps/api/.env` 含 `NODE_ENV=production`，Prisma 自动载入覆盖未设置的 NODE_ENV，使夹具 HTTP origin 被生产 HTTPS 校验拒绝 | 修复 `apps/api/tests/browser-server.ts` 显式设 `NODE_ENV: "test"`；重跑 5 passed。非生产代码问题，但属于可复现测试夹具缺陷 |
| 1 个 mock E2E 超时（`audit.spec.ts:50` 等待“信息与证据”） | 中间一次 mock E2E 与 live E2E **并行**运行时 | 两套浏览器/服务并发造成资源竞争（4.5s 动作超时）；单独重跑基线 26 passed、最终 27 passed | 不修改测试断言；最终记录使用单独运行结果；列为并发运行注意项 |
| 新增 Worker 构造失败测试首次失败 | 定向测试 | 成功重试留下 cached worker，未触发第二次构造 | 测试用 fake timers 推进 15s 触发空闲回收后再测持续失败；最终通过 |
| `twin-routes` 新测试 Prisma JSON 类型错误 | 类型检查 | 测试直接传递归 RuleCheck 到 Prisma JSON | 改用仓库 `json()` 序列化助手；类型检查通过 |
| `Publish.tsx` `reloadSource` 声明前使用 | 类型检查 | 新增 useLayoutEffect 放在 useWrite 声明前 | 调整声明顺序；类型检查通过 |
| 测试后出现 `apps/api/undefined/` | 基线 API 测试后 git status | 空环境 source-mode Worker 的 tsx loader 用 `os.tmpdir()` 得到相对 `undefined/temp` 缓存路径 | 修复 `compute.ts` 传入 TEMP/TMP；删除生成的未跟踪目录；最终全量测试后不再出现 |

## 5. 未执行/受限测试（不得声称通过）

1. `docker build -f apps/api/Dockerfile .` 与 Docker 版 `deploy/rehearse-restore.sh`：本机无 Docker；原始 HEAD 的 Cloud CI 曾记录 Docker build 成功（外部历史证据），本次修复分支未在本地/远端完成新镜像构建验证。
2. 目标资源档位 `1 vCPU/1 GiB`、`2 vCPU/2 GiB`、`2 vCPU/4 GiB` 的 Linux cgroup v2 容量/soak：未执行；本地结果仅为 16 逻辑 CPU/16 GiB Windows 开发宿主的未限定描述性数据。
3. 长时间 soak（如 3600s）与 Linux 上重跑 capacity/soak/bench：未执行（仅 60s Windows 开发宿主）。
4. 真实 MSH/MC 环境联调（需授权会话、映射、虚构/授权数据）、真实上游故障注入（上传后中断等）：未执行；新 MSH 学习导入仅用本地模拟上游测试。
5. 真实付费模型（OpenAI/DeepSeek/Qwen/兼容服务）安全、提示注入、质量、费用与数据保护验收：未执行（无凭证/未授权）。
6. 真实辅助技术（NVDA/JAWS/VoiceOver/TalkBack）、真实触屏/Apple 设备、Safari/Firefox、完整 200% 全页面/全语言人工审校、axe 全量扫描：未执行；本次仅 Chromium 200% 家长页几何 + mock/live 自动化。
7. 真实学校监护身份核验、真实教师/家长/学生 UAT、生产备份恢复与运营演练：未执行。
8. GitHub Actions 对本次修复提交的 CI：文档定稿时尚未推送/触发；推送后以新 PR 的 `verify` 结果为准（见最终交付说明）。
