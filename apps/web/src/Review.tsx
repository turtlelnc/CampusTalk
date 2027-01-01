import { tr, locale } from "./i18n";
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
    <span className={"badge " + (f.proposal ? "pending" : f.status)}>
      {kinds[f.kind]} · {f.proposal ? tr("更正待确认") : statuses[f.status]}
    </span>
  );
}
const show = (v: Value) =>
  v === null
    ? tr("未知")
    : typeof v === "boolean"
      ? v
        ? tr("是")
        : tr("否")
      : String(v);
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
        {all ? tr("待确认") : tr("信息与证据")} <small>{items.length}</small>
        {all && items.length > 3 && (
          <button onClick={all}>{tr("查看全部")}</button>
        )}
      </h2>
      {!items.length && <p>{all ? tr("没有待确认的信息") : tr("暂无记录")}</p>}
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
              <strong>
                {show(f.value)}
                {f.proposal && " → " + show(f.proposal.value)}
              </strong>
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
      tr("原始消息不可用"),
  );
  return (
    <details open>
      <summary>{tr("查看原始消息")}</summary>
      <p>{error ?? data ?? tr("正在获取消息…")}</p>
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
  const stale =
    f.status === "conflicted" &&
    f.evidence.some((e) =>
      ["model_inference", "calculation"].includes(e.source_type),
    );
  const [edit, toggle] = useState(false),
    [value, set] = useState(f.proposal?.value ?? f.value),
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
    <Modal title={tr("信息详情")} close={close}>
      <Badge fact={f} />
      {stale && <p>{tr("依据已变更，请拒绝旧建议并重新分析。")}</p>}
      <h3>
        {label} · {show(f.value)}
        {f.proposal && " → " + show(f.proposal.value)}
      </h3>

      <h3>{tr("来源与证据")}</h3>
      {sessionId &&
        f.evidence
          .filter((x) => !x.quote && x.source_type === "user_message")
          .map((x) => (
            <Original
              key={x.source_id}
              session={sessionId}
              source={x.source_id}
            />
          ))}
      {f.evidence.length ? (
        [
          ...f.evidence.filter((x) => x.source_type !== "existing_fact"),
          ...(f.proposal ? [f.proposal.evidence] : []),
        ].map((e, i) => (
          <p key={i}>
            {e.source_type === "user_message"
              ? tr("原始消息")
              : e.source_type === "calculation"
                ? tr("按两次记录计算")
                : e.source_type === "model_inference"
                  ? tr("AI 建议")
                  : e.source_type === "tool_result"
                    ? tr("作业系统")
                    : e.source_type === "undo"
                      ? tr("已撤销")
                      : e.source_type === "view_action"
                        ? tr("手动录入")
                        : e.source_type === "correct" ||
                            e.source_type === "user_correction"
                          ? tr("人工更正")
                          : e.source_type === "confirm"
                            ? tr("人工确认")
                            : e.source_type === "reject"
                              ? tr("人工拒绝")
                              : e.source_type}{" "}
            {e.at && new Date(e.at).toLocaleString(locale())}
            {e.quote && <q>{e.quote}</q>}
            {e.reason && (
              <span>
                　{tr("更正依据：")}
                {e.reason}
              </span>
            )}
          </p>
        ))
      ) : (
        <p>{tr("未提供证据")}</p>
      )}
      <details>
        <summary>{tr("来源编号与版本")}</summary>
        {f.evidence.map((e, i) => (
          <p key={i}>{e.source_id}</p>
        ))}
        {tr("版本")} {f.revision}
      </details>
      {f.revision > 1 &&
        !f.proposal &&
        f.status !== "conflicted" &&
        ["confirm", "reject", "user_correction", "correct"].includes(
          f.evidence.at(-1)?.source_type ?? "",
        ) && (
          <button disabled={busy} onClick={() => decide("undo")}>
            {tr("撤销上次审核")}
          </button>
        )}
      {f.kind === "inference" && (
        <p>{tr("确认后仍保留为推断，不能替代教师评价。")}</p>
      )}
      {error && <p role="alert">{error}</p>}
      {(f.proposal || ["pending", "conflicted"].includes(f.status)) &&
        (edit && field ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              decide("correct");
            }}
          >
            <Input field={field} value={value} onChange={set} />
            <label>
              {tr("更正依据")}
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
              {tr("提交更正")}
            </button>
          </form>
        ) : (
          <footer>
            <button
              disabled={busy}
              className="danger"
              onClick={() => decide("reject")}
            >
              {tr("拒绝")}
            </button>
            <button
              disabled={stale || busy || !field}
              onClick={() => toggle(true)}
            >
              {tr("更正")}
            </button>
            <button
              disabled={stale || busy || !field || !valid(field, f.value)}
              className="primary"
              onClick={() => decide("confirm")}
            >
              {f.proposal ? tr("确认修改") : tr("确认")}
            </button>
          </footer>
        ))}
    </Modal>
  );
}
