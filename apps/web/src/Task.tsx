import { useState, useEffect, useRef } from "react";
import { z } from "zod";
import { Activity } from "lucide-react";
import {
  approval,
  clarification,
  states,
  status,
  task,
  type Task,
} from "./protocol";
import { request, key, list, stream, GatewayError, type Packet } from "./api";
import { useWrite, Load, useData } from "./hooks";
const end = ["completed", "cancelled", "failed", "interrupted"];
const terminal = new Map(end.map((s) => ["task." + s, s]));
const table = z.object({
  columns: z.array(z.string()),
  rows: z.array(z.array(z.union([z.string(), z.number(), z.boolean()]))),
});
const report = z.object({
  sections: z.array(z.object({ heading: z.string(), body: z.string() })),
});
const tools: Record<string, string> = {
  compare_mastery: "对比知识点正确率",
  propose_schema_update: "建议增加列",
  propose_archive: "准备归档",
  create_space: "建立信息空间",
  query_records: "核对记录",
  list_spaces: "查找信息空间",
  get_space: "读取表格结构",
  propose_fact: "追加记录",
  propose_fact_update: "提出更正",
  refresh_space: "更新复习记录",
  get_assignment_stats: "读取作业统计",
  list_assignments: "查找作业",
  create_practice_draft: "准备重练草稿",
  grade_homework: "准备批改",
  get_common_mistakes: "整理错题",
  get_class_behavior: "读取班级德育记录",
  create_lesson_plan: "整理讲评方案",
  clarify: "等待补充信息",
};
function Results({ task }: { task: Task }) {
  return (
    <>
      {!!task.steps?.length && (
        <details className="steps">
          <summary>查看执行步骤</summary>
          {task.steps.map((s, i) => (
            <p key={i}>
              {new Date(s.at).toLocaleTimeString()}　
              {tools[s.name] ?? "校园工具"}　
              {s.event === "tool.started"
                ? "开始"
                : s.event === "tool.failed"
                  ? "失败"
                  : "完成"}
            </p>
          ))}
        </details>
      )}
      {task.receipt && (
        <p>
          MSH 回执　{task.receipt.id ?? task.receipt.submissionId}{" "}
          {task.receipt.recognized === false ? "识别结果待核实" : ""}
        </p>
      )}
      {task.artifacts?.map((item) => {
        const grid = table.safeParse(item.data),
          doc = report.safeParse(item.data);
        const text = z.object({ text: z.string() }).safeParse(item.data);
        if (!grid.success && !doc.success && !text.success) return null;
        return (
          <section key={item.id} className="panel outcome">
            <h3>{item.title}</h3>
            {!!item.sources?.length && (
              <details>
                <summary>数据来源</summary>
                {item.sources.map((x, i) => (
                  <p key={i}>
                    {x.system}　{new Date(x.queriedAt).toLocaleString()}
                  </p>
                ))}
              </details>
            )}
            {grid.success && (
              <table>
                <thead>
                  <tr>
                    {grid.data.columns.map((c, i) => (
                      <th key={i}>{c}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {grid.data.rows.map((row, i) => (
                    <tr key={i}>
                      {row.map((v, j) => (
                        <td key={j}>{String(v)}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {doc.success &&
              doc.data.sections.map((s, i) => (
                <div key={i}>
                  <strong>{s.heading}</strong>
                  <p>{s.body}</p>
                </div>
              ))}
            {text.success && <p>{text.data.text}</p>}
          </section>
        );
      })}
    </>
  );
}
function show(value: unknown) {
  return typeof value === "string" ? value : JSON.stringify(value, null, 2);
}
export function TaskPanel({
  compact,
  initial,
  refresh,
}: {
  initial: Task;
  compact?: boolean;
  refresh: () => void;
}) {
  const [snapshot, set] = useState(initial),
    [connection, warn] = useState(""),
    [attempt, retry] = useState(0);
  const [progress, report] = useState("");
  const [submitted, mark] = useState<string[]>([]);
  const [answer, type] = useState("");
  const { run, busy, error } = useWrite(refresh);
  const path = "/tasks/" + key(initial.id);
  const cursor = useRef(-1);
  const done = end.includes(snapshot.status);
  const [approvalEpoch, reloadApprovals] = useState(0);
  const approvals = useData(
    path + snapshot.status,
    attempt + approvalEpoch,
    (signal) =>
      snapshot.status === "waiting_approval"
        ? list(path + "/approvals", approval, signal)
        : Promise.resolve([]),
  );
  useEffect(() => {
    if (
      end.includes(initial.status) ||
      (initial.last_seq !== undefined && initial.last_seq >= cursor.current)
    )
      set(initial);
  }, [initial]);
  useEffect(() => {
    if (done) return;
    const control = new AbortController(),
      { signal } = control;
    let timer: number | undefined;
    function receive(p: Packet) {
      if (signal.aborted || p.seq <= cursor.current) return;
      cursor.current = p.seq;
      warn("");
      const x = p.payload;
      if (p.event === "tool.started" && typeof x.name === "string")
        report("正在" + (tools[x.name] ?? "查询") + "…");
      if (p.event === "tool.completed") report("正在整理回复…");
      if (x.name === "create_space") {
        if (p.event === "tool.started") report("正在校验空间字段和记录…");
        if (p.event === "tool.failed") report("记录未通过校验，正在核对原文…");
        if (p.event === "tool.completed")
          report("信息空间已生成，正在整理回复…");
      }
      const s = status.safeParse(
        p.event === "task.status" ? x.status : terminal.get(p.event),
      );
      if (s.success) {
        set((t) => ({ ...t, status: s.data }));
        if (end.includes(s.data)) {
          control.abort();
          refresh();
        }
      }
      if (p.event === "approval.required") refresh();
      if (p.event === "approval.required" && approval.safeParse(x).success) {
        set((t) => ({ ...t, status: "waiting_approval" }));
        reloadApprovals((n) => n + 1);
      }
      const q = clarification.safeParse(x);
      if (p.event === "clarification.required" && q.success)
        set((t) => ({ ...t, status: "waiting_input", clarification: q.data }));
      if (
        [
          "schema.updated",
          "facts.updated",
          "view.updated",
          "message.completed",
        ].includes(p.event)
      )
        refresh();
    }
    async function connect() {
      try {
        await stream(initial.id, cursor.current, signal, receive);
      } catch (e) {
        if (signal.aborted) return;
        if (e instanceof GatewayError && e.status === 410) {
          try {
            const next = await request(path, task, undefined, "GET", signal);
            if (signal.aborted || next.id !== initial.id) return;
            cursor.current = next.last_seq ?? -1;
            set(next);

            refresh();
            if (end.includes(next.status)) return;
          } catch {
            warn("任务快照不可用");
          }
        } else if (
          e instanceof GatewayError &&
          [401, 403, 404].includes(e.status)
        ) {
          warn("无法订阅任务");
          return;
        }
      }
      if (!signal.aborted) {
        warn("事件流中断，正在重连…");
        timer = window.setTimeout(connect, 1800);
      }
    }
    void connect();
    return () => {
      control.abort();
      clearTimeout(timer);
    };
  }, [initial.id, done, refresh, attempt, path]);
  const requests = approvals.data ?? [];
  const q = snapshot.clarification;
  if (compact && done && snapshot.status === "completed")
    return <Results task={snapshot} />;
  return (
    <section className="task">
      {!compact && (
        <>
          <h3>{snapshot.summary ?? "历史任务"}</h3>
          {snapshot.started && (
            <p>
              {new Date(snapshot.started).toLocaleString()}　
              {snapshot.finished &&
                (
                  (Date.parse(snapshot.finished) -
                    Date.parse(snapshot.started)) /
                  1000
                ).toFixed(1) + " 秒"}
              　
              {snapshot.model_id === "school-default"
                ? "学校助手"
                : snapshot.model_id && snapshot.model_id.length > 30
                  ? "个人模型"
                  : snapshot.model_id}
            </p>
          )}
        </>
      )}
      <header>
        <h3>
          <Activity />
          {states[snapshot.status]}
        </h3>
        {!done && (
          <button
            title="停止不会撤销已完成的业务操作"
            disabled={busy || snapshot.status === "cancelling"}
            onClick={() =>
              run(async () => {
                await request(path + "/cancel", z.object({}), {});
              })
            }
          >
            停止任务
          </button>
        )}
      </header>
      {snapshot.status === "running" && progress && (
        <p role="status">{progress}</p>
      )}
      {!done && connection && (
        <p role="status">
          {connection}
          <button onClick={() => retry((n) => n + 1)}>重新连接</button>
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {snapshot.status === "failed" && (
        <p role="alert">
          {snapshot.error === "CHANGE_NOT_SAVED"
            ? "未能保存更改，请核对记录和来源后重试。"
            : snapshot.error === "SPACE_NOT_CREATED"
              ? "记录未通过校验，未创建空间。请补充原始记录，区分事实、推断和计划后重试。"
              : snapshot.error === "INVALID_TOOL_RESPONSE"
                ? "模型返回了无效工具指令，请检查空间列表后再试。"
                : snapshot.error === "VERIFY_IN_MSH"
                  ? "请在 MSH 核实执行结果。"
                  : "未能完成请求，请检查授权或模型配置。"}
        </p>
      )}
      <Results task={snapshot} />
      {snapshot.status === "waiting_approval" && (
        <Load error={approvals.error} retry={() => retry((n) => n + 1)}>
          {requests.length ? (
            requests.map((a) => (
              <div key={a.approval_id}>
                <strong>{a.operation.summary}</strong>
                <p>到期 {new Date(a.expires_at).toLocaleString()}</p>
                <details>
                  <summary>操作详情</summary>
                  <pre>{show(a.operation.arguments)}</pre>
                </details>
                {submitted.includes(a.approval_id) && (
                  <p role="status">已提交决定，等待执行结果。</p>
                )}
                <footer>
                  {(["reject", "approve"] as const).map((d) => (
                    <button
                      key={d}
                      className={d === "approve" ? "primary" : "danger"}
                      disabled={
                        busy ||
                        submitted.includes(a.approval_id) ||
                        Date.parse(a.expires_at) <= Date.now()
                      }
                      onClick={() =>
                        run(async () => {
                          if (Date.parse(a.expires_at) <= Date.now())
                            throw new GatewayError(409, "审批已过期");
                          await request(
                            "/approvals/" + key(a.approval_id) + "/decision",
                            z.object({}),
                            { decision: d, operation_hash: a.operation_hash },
                          );
                          mark((old) => [...old, a.approval_id]);
                        })
                      }
                    >
                      {d === "approve" ? "批准操作" : "拒绝操作"}
                    </button>
                  ))}
                </footer>
              </div>
            ))
          ) : (
            <p>
              正在等待有效审批请求{" "}
              <button onClick={() => reloadApprovals((n) => n + 1)}>
                刷新审批
              </button>
            </p>
          )}
        </Load>
      )}
      {snapshot.status === "waiting_input" && !q && <p>正在等待补充问题…</p>}
      {snapshot.status === "waiting_input" && q && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              await request(
                "/clarifications/" + key(q.clarification_id) + "/answer",
                z.object({}),
                { answer },
              );
              type("");
            });
          }}
        >
          <label>
            {q.question}
            <input
              required
              value={answer}
              onChange={(e) => type(e.target.value)}
            />
          </label>
          <button disabled={busy || !answer.trim()}>提交补充</button>
        </form>
      )}
    </section>
  );
}
