# 校语 v0.1 联调草案

以 /api/v1 为前缀。两份 openapi.yaml 由 pnpm contract 同步生成。请前端负责人评审后冻结。未改动前端。
所有写请求含登录必须发送 X-CampusTalk: 1 或 X-Requested-With: CampusTalk，并附带精确匹配 FRONTEND_ORIGIN 的 Origin。浏览器开启 credentials。JSON 使用 ok、request_id、data 或 error，并提供等值 requestId。
用户、空间、模型及集成列表提供 name，澄清接口同时接受 answer。记录 values 只包含已确认值，推断须继续显示 kind。模型列表的 id 用作 model_id。attachments 接受 0 至 5 个本人通过 POST /files 上传的文件 ID，reasoning_effort 为 null。每个文件最多 2 MiB，批改仅支持 PNG、JPEG、PDF。会话消息需要 client_message_id。独立 POST /tasks 以用户和 client_message_id 去重并创建会话。通过任务详情取得 session_id。
SSE 使用 Last-Event-ID 数字序号，按 task_id + seq 去重，同时提供 taskId、eventId 和 type。会话消息创建的任务以 waiting_approval 兼容 Web，独立任务采用 awaiting_approval，统一 runtime_status 为 awaiting_approval。已结束任务回放完关闭，请主动关闭 EventSource。审批请求必须携带原 operation_hash 和 decision。编辑草稿使用草稿 version 作为 expected_revision，改动后使用新审批。
空间由 schemas、records、views 组成。新增和编辑记录均以 View revision 为 expected_revision，事实更新后重新获取 View revision，更正用 Fact revision。arguments 键为稳定字段 ID。所有显示值视为纯文本，按 kind 和 status 分开展示。严禁执行模型输出或把文本作为 HTML 插入。

GET /spaces/{id}/events 提供空间变更长连接，复用任务事件格式，task_id 为该空间 ID。首次进入空间先取快照，以快照 seq 作为 Last-Event-ID。schema.updated 后刷新 Schema 和受影响的 View，facts.updated 后刷新记录和 pending。
GET /tasks/{id}/approvals 只返回当前 pending 请求。选题、标题或数据变化后，必须刷新预览。SOURCE_CHANGED 需重新生成草稿，VERIFY_IN_MSH 必须由人工核实。禁止把模型文字当作业务成功回执。
对话只推送最终消息，工具调用及错误留在受控审计和模型上下文。SSE 保留状态、结果、必要的审批和澄清事件。客户端关闭连接不会取消已受理任务，重新连接通过 Last-Event-ID 获取结果。上传完成前断线需重新上传。批改需在同一消息附带文件，明确班级、作业与学生映射 ID。grade_homework 审批通过后由服务端向 MSH 发送 multipart 并请求识别批改，receipt.submissionId 为真实提交编号。MSH 可能按其自身策略自动复核。遇到 VERIFY_IN_MSH 必须先核实，禁止重传。
运维配置、上游版本及隔离测试见 [后端手册](../apps/api/README.md)。


## 教师注册与内嵌授权

- POST /api/v1/workbenches/{id} 接受空对象。id 为 MSH 或 MC，本机返回同主机的工作台 URL。HTTPS 网关返回同源 /_open/{id} 跳转地址，必须从已登录的主站打开。仅限已完成学校绑定的教师和管理员；每个已注册学校使用独立 school_id，首次开通或重试进入时自动建立两个系统的账号和身份映射。浏览器不接收业务令牌。内部 POST /api/campus/provision 仅供本机专用服务使用，要求系统独立密钥、已验证的学校与用户信息，并校验已有用户、学校和角色不发生冲突。
- POST /api/v1/school/teachers 创建的教师直接归属当前管理员的学校。自行注册仍需邀请码。
- POST /api/v1/school/imports 使用 multipart 的 file 和可选 model 字段。第一张表最多 50 人、26 列、1 MiB，使用账号和姓名列，不含公式。AI 仅分析表头。返回预览 id、ai、items 和 expiresAt。
- POST /api/v1/school/imports/{id}/confirm 需原管理员在十分钟内提交 {"confirm":true}。事务创建后返回 items 中每人的 username、仅显示一次的 password 及未开通系统 pending。重复提交返回 409。
