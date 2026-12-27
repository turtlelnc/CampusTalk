import { useState } from "react";
import { z } from "zod";
import {
  ChevronRight,
  ClipboardCheck,
  Lightbulb,
  CalendarCheck,
  FileCheck2,
} from "lucide-react";
import {
  type Field,
  type Fact,
  type Value,
  kinds,
  statuses,
  valid,
} from "./protocol";
import { Modal, Input } from "./Editor";
import { useWrite, useData } from "./hooks";
import { message } from "./protocol";
import { key, request, list } from "./api";
export function Badge({ fact: f }: { fact: Fact }) {
  return (
    <span className={"badge " + f.status}>
      {kinds[f.kind]} · {statuses[f.status]}
    </span>
  );
}
const show = (v: Value) =>
  v === null ? "未知" : typeof v === "boolean" ? (v ? "是" : "否") : String(v);
export function Queue({
  items,
  inspect,
  label,
  all,
}: {
  items: Fact[];
  inspect: (f: Fact) => void;
  label: (f: Fact) => string;
  all?: () => void;
}) {
  return (
    <section className={"panel " + (all ? "queue" : "wide")}>
      <h2>
        <ClipboardCheck />
        {all ? "待确认" : "信息与证据"} <small>{items.length}</small>
        {all && items.length > 3 && <button onClick={all}>查看全部</button>}
      </h2>
      {!items.length && <p>{all ? "没有待确认的信息" : "暂无记录"}</p>}
      {items.slice(0, all ? 3 : undefined).map((f) => {
        const Icon = {
          fact: FileCheck2,
          plan: CalendarCheck,
          inference: Lightbulb,
        }[f.kind];
        return (
          <button
            className={"review " + f.kind}
            key={f.id}
            onClick={() => inspect(f)}
          >
            <Icon />
            <span>
              <strong>{show(f.value)}</strong>
              <small>
                {label(f)}　<Badge fact={f} />
              </small>
            </span>
            <ChevronRight />
          </button>
        );
      })}
    </section>
  );
}
function Original({ session, source }: { session: string; source: string }) {
  const { data, error } = useData(
    session + "-" + source,
    0,
    async (signal) =>
      (
        await list("/sessions/" + key(session) + "/messages", message, signal)
      ).find((m) => m.id === source && m.role === "user")?.content ??
      "原始消息不可用",
  );
  return (
    <details>
      <summary>查看原始消息</summary>
      <p>{error ?? data ?? "正在获取消息…"}</p>
    </details>
  );
}
export function Review({
  sessionId,
  f,
  field,
  close,
  refresh,
  label,
}: {
  sessionId?: string;
  f: Fact;
  field?: Field;
  close: () => void;
  refresh: () => void;
  label: string;
}) {
  const [edit, toggle] = useState(false),
    [value, set] = useState(f.value),
    [reason, explain] = useState("");
  const { busy, error, run } = useWrite(refresh);
  function decide(decision: string) {
    void run(async () => {
      await request("/facts/" + key(f.id) + "/resolve", z.object({}), {
        decision,
        expected_revision: f.revision,
        ...(decision === "correct" ? { value, reason } : {}),
      });
      close();
    });
  }
  return (
    <Modal title="信息详情" close={close}>
      <Badge fact={f} />
      <h3>
        {label} · {show(f.value)}
      </h3>
      <p>
        主体 {f.subject_id} · 结构 v{f.schema_version} · 修订 {f.revision}
      </p>
      <h3>来源与证据</h3>
      {sessionId &&
        f.evidence
          .filter((x) => x.source_type === "user_message")
          .map((x) => (
            <Original
              key={x.source_id}
              session={sessionId}
              source={x.source_id}
            />
          ))}
      {f.evidence.length ? (
        f.evidence.map((e, i) => (
          <p key={i}>
            {e.source_type === "user_message"
              ? "教师原始消息"
              : e.source_type === "correct"
                ? "人工更正"
                : e.source_type === "confirm"
                  ? "人工确认"
                  : e.source_type === "reject"
                    ? "人工拒绝"
                    : e.source_type}{" "}
            · {e.source_id}
            {e.reason && <span>　更正依据：{e.reason}</span>}
          </p>
        ))
      ) : (
        <p>未提供证据</p>
      )}
      {!!f.dependencies.length && <p>关联依据 {f.dependencies.join("、")}</p>}
      {f.kind === "inference" && <p>确认后仍保留为推断，不能替代教师评价。</p>}
      {error && <p role="alert">{error}</p>}
      {["pending", "conflicted"].includes(f.status) &&
        (edit && field ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              decide("correct");
            }}
          >
            <Input field={field} value={value} onChange={set} />
            <label>
              更正依据
              <input
                required
                maxLength={120}
                value={reason}
                onChange={(e) => explain(e.target.value)}
              />
            </label>
            <button
              className="primary"
              disabled={
                busy ||
                !reason.trim() ||
                value === f.value ||
                !valid(field, value)
              }
            >
              提交更正
            </button>
          </form>
        ) : (
          <footer>
            <button
              disabled={busy}
              className="danger"
              onClick={() => decide("reject")}
            >
              拒绝
            </button>
            <button disabled={busy || !field} onClick={() => toggle(true)}>
              更正
            </button>
            <button
              disabled={busy || !field || !valid(field, f.value)}
              className="primary"
              onClick={() => decide("confirm")}
            >
              确认
            </button>
          </footer>
        ))}
    </Modal>
  );
}
