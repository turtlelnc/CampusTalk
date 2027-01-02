import { useState } from "react";
import { z } from "zod";
import { request, key } from "./api";
import { tr, locale, gatewayMessage } from "./i18n";
import { Load, useData, useWrite } from "./hooks";
import { Modal } from "./Editor";
import {
  memberName,
  roleLabel,
  type Detail,
  available,
  validZone,
} from "./Classroom";
import { type TabProps, useCreation, isTeacher } from "./relay-data";
const templateSchema = z.looseObject({
  id: z.string(),
  title: z.string(),
  description: z.string(),
  roles: z.array(z.string()),
});

const eventSchema = z.looseObject({
  seq: z.number(),
  type: z.string(),
  timestamp: z.string(),
  payload: z
    .looseObject({
      note: z.string().optional(),
      reason: z.string().optional(),
      assigneeId: z.string().optional(),
      to: z.string().optional(),
    })
    .catch({}),
});
export const taskSchema = z.looseObject({
  revision: z.int().optional(),
  id: z.string(),
  title: z.string(),
  status: z.string(),
  template: z.string(),
  dueAt: z.string().nullable().optional(),
  assigneeId: z.string().nullable().optional(),
  payload: z
    .looseObject({
      escalated: z.boolean().optional(),
      notes: z.string().optional(),
      evidence: z
        .array(
          z.looseObject({
            note: z.string().optional(),
            count: z.number().optional(),
            items: z.array(z.string()).optional(),
          }),
        )
        .optional(),
      reviewNote: z.string().optional(),
    })
    .optional(),
  events: z.array(eventSchema).optional(),
});
type TaskInfo = z.infer<typeof taskSchema>;

function taskStatus(s: string) {
  switch (s) {
    case "draft":
      return tr("草稿");
    case "assigned":
      return tr("已分派");
    case "running":
      return tr("执行中");
    case "needs_verification":
      return tr("待核验");
    case "needs_evidence":
      return tr("需补证");
    case "completed":
      return tr("已完成");
    case "cancelled":
      return tr("已取消");
    default:
      return s;
  }
}

function stamp(date: string, timezone?: string) {
  const timeZone = timezone && validZone(timezone) ? timezone : "UTC";
  return new Intl.DateTimeFormat(locale(), {
    timeZone,
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(new Date(date));
}
function TaskHistory({
  task,
  detail,
  refresh,
}: {
  task: TaskInfo;
  detail: Detail;
  refresh: () => void;
}) {
  const history = useData(
    "duty-log:" + detail.id + ":" + task.id,
    task.revision ?? 0,
    (signal) =>
      request(
        "/classes/" + key(detail.id) + "/tasks/" + key(task.id),
        taskSchema,
        undefined,
        "GET",
        signal,
      ),
  );
  const labels: Record<string, string> = {
    "task.created": tr("班务已创建"),
    "task.assigned": tr("班务已分派"),
    "task.reassigned": tr("班务已改派"),
    "task.started": tr("已接班"),
    "task.evidence": tr("已提交佐证"),
    "task.completed": tr("已完成"),
    "task.needs_evidence": tr("需补证"),
    "task.help_requested": tr("已申请帮助"),
    "task.issue": tr("异常已上报"),
    "task.handover": tr("已交接"),
    "task.rotated": tr("已轮值"),
    "task.cancelled": tr("已取消"),
  };
  return (
    <Load error={history.error} retry={refresh}>
      {history.data &&
        (history.data.events?.length ? (
          <ol className="relayEvents" aria-label={tr("班务动态")}>
            {history.data.events.map((e) => {
              const to = e.payload.to ?? e.payload.assigneeId;
              return (
                <li key={e.seq}>
                  <span>
                    {labels[e.type] ?? tr("记录已更新")}
                    {to && " · " + memberName(detail, to)}
                  </span>{" "}
                  <time dateTime={e.timestamp}>
                    {stamp(e.timestamp, detail.timezone)}
                  </time>
                  {(e.payload.note || e.payload.reason) && (
                    <p>{e.payload.note || e.payload.reason}</p>
                  )}
                </li>
              );
            })}
          </ol>
        ) : (
          <p>{tr("暂无记录")}</p>
        ))}
    </Load>
  );
}
function TaskCard({
  classId,
  detail,
  role,
  task,
  refresh,
}: {
  classId: string;
  detail: Detail;
  role: string;
  task: TaskInfo;
  refresh: () => void;
}) {
  const { run, busy, error } = useWrite(refresh);
  const [assignee, setAssignee] = useState("");
  const [note, setNote] = useState("");
  const [cancel, confirmCancel] = useState(false);
  const [open, setOpen] = useState(false);
  const act = (body: object) =>
    run(async () => {
      await request(
        "/classes/" + key(classId) + "/tasks/" + key(task.id) + "/actions",
        z.looseObject({}),
        { ...body, expected_revision: task.revision },
      );
      setNote("");
      setAssignee("");
      confirmCancel(false);
    });
  const assignedToMe =
    !!detail.myMemberId && task.assigneeId === detail.myMemberId;
  const canAssign = isTeacher(role) || assignedToMe;
  const ended = ["completed", "cancelled"].includes(task.status);
  const action = isTeacher(role)
    ? task.status === "draft"
      ? "assign"
      : "reassign"
    : "handover";
  const myMember = detail.members.find((m) => m.id === task.assigneeId);
  return (
    <li className="relayTask">
      <div className="relayTaskHead">
        <strong>{task.title}</strong>
        <span className={"relayStatus st-" + task.status}>
          {taskStatus(task.status)}
        </span>
        {task.payload?.escalated && (
          <span className="relayFlag">{tr("异常已上报")}</span>
        )}
      </div>
      <p className="relayMeta">
        {tr("负责人")}：{memberName(detail, task.assigneeId)}
        {task.dueAt && (
          <>
            {" · "}
            {tr("截止")} {stamp(task.dueAt, detail.timezone)}
          </>
        )}
        {myMember && <> · {roleLabel(myMember.role)}</>}
      </p>
      {task.payload?.notes && <p>{task.payload.notes}</p>}
      {!!task.payload?.evidence?.length && (
        <div className="evidenceLog">
          <strong>{tr("提交内容")}</strong>
          {task.payload.evidence.map((e, i) => (
            <p key={i}>
              {[
                e.note,
                e.count != null ? e.count + " " + tr("件") : null,
                e.items?.join(" · "),
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          ))}
        </div>
      )}
      {task.payload?.reviewNote && (
        <p>
          {tr("核验意见")} · {task.payload.reviewNote}
        </p>
      )}
      {assignedToMe && ["running", "needs_evidence"].includes(task.status) && (
        <label>
          {tr("佐证或问题说明")}
          <textarea
            maxLength={2000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
      )}
      {isTeacher(role) && task.status === "needs_verification" && (
        <label>
          {tr("核验意见")}
          <input
            maxLength={2000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
      )}
      <div className="relayActions">
        {canAssign && !ended && task.status !== "needs_verification" && (
          <>
            <label>
              {tr("分派给")}
              <select
                value={assignee}
                onChange={(e) => setAssignee(e.target.value)}
                aria-label={tr("分派给")}
              >
                <option value="">{tr("选择成员")}</option>
                {detail.members
                  .filter((m) => available(m) && m.id !== task.assigneeId)
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {memberName(detail, m.id) + " · " + roleLabel(m.role)}
                    </option>
                  ))}
              </select>
            </label>
            <button
              className={action === "assign" ? "primary" : "outlined"}
              disabled={busy || !assignee}
              onClick={() => act({ action, assigneeId: assignee })}
            >
              {action === "assign"
                ? tr("分派")
                : action === "handover"
                  ? tr("交棒")
                  : tr("改派")}
            </button>
          </>
        )}
        {assignedToMe && task.status === "assigned" && (
          <button
            className="primary"
            disabled={busy}
            onClick={() => act({ action: "start" })}
          >
            {tr("接班")}
          </button>
        )}
        {assignedToMe &&
          (task.status === "running" || task.status === "needs_evidence") && (
            <>
              <button
                className="primary"
                disabled={busy || !note.trim()}
                onClick={() =>
                  act({
                    action: "submit_evidence",
                    evidence: { note: note.trim() },
                  })
                }
              >
                {task.status === "needs_evidence"
                  ? tr("补充佐证并重新提交")
                  : tr("提交佐证")}
              </button>
              {task.status === "running" && (
                <>
                  <button
                    className="outlined"
                    disabled={busy || !note.trim()}
                    onClick={() =>
                      act({ action: "report_issue", note: note.trim() })
                    }
                  >
                    {tr("报告问题")}
                  </button>
                  <button
                    className="outlined"
                    disabled={busy || !note.trim()}
                    onClick={() =>
                      act({ action: "request_help", note: note.trim() })
                    }
                  >
                    {tr("求助")}
                  </button>
                </>
              )}
            </>
          )}
        {isTeacher(role) && task.status === "needs_verification" && (
          <>
            <button
              className="primary"
              disabled={busy}
              onClick={() =>
                act({ action: "verify", pass: true, note: note.trim() })
              }
            >
              {tr("核验通过")}
            </button>
            <button
              className="outlined"
              disabled={busy || !note.trim()}
              onClick={() =>
                act({ action: "verify", note: note.trim(), pass: false })
              }
            >
              {tr("需补证")}
            </button>
          </>
        )}
        {isTeacher(role) &&
          !["completed", "cancelled"].includes(task.status) && (
            <button
              className="outlined"
              disabled={busy}
              onClick={() => confirmCancel(true)}
            >
              {tr("取消任务")}
            </button>
          )}
        <button
          className="inline"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? tr("收起记录") : tr("查看记录")}
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {open && <TaskHistory task={task} detail={detail} refresh={refresh} />}
      {cancel && (
        <Modal title={tr("取消任务")} close={() => confirmCancel(false)}>
          <p>{task.title}</p>
          <p>{tr("此操作会结束本次班务。")}</p>
          {error && <p role="alert">{error}</p>}
          <footer>
            <button onClick={() => confirmCancel(false)}>
              {tr("继续编辑")}
            </button>
            <button
              className="danger"
              disabled={busy}
              onClick={() => act({ action: "cancel", note: tr("教师取消") })}
            >
              {tr("确认取消")}
            </button>
          </footer>
        </Modal>
      )}
    </li>
  );
}

export function TasksTab({
  classId,
  detail,
  role,
  version,
  refresh,
}: TabProps) {
  const submitNew = useCreation();
  const [filter, setFilter] = useState("");
  const [templateId, setTemplateId] = useState("cleaning-duty");
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");
  const [initial, setInitial] = useState("");
  const [created, done] = useState(false);
  const { run, busy, error } = useWrite(refresh);
  const templates = useData("relay-templates:" + role, version, (signal) =>
    !isTeacher(role)
      ? Promise.resolve({ items: [] })
      : request(
          "/relay/templates",
          z.looseObject({ items: z.array(templateSchema) }),
          undefined,
          "GET",
          signal,
        ),
  );
  const tasks = useData(
    "relay-tasks:" + classId + ":" + filter,
    version,
    (signal) =>
      request(
        "/classes/" +
          key(classId) +
          "/tasks" +
          (filter ? "?status=" + filter : ""),
        z.array(taskSchema),
        undefined,
        "GET",
        signal,
      ),
  );
  const list = tasks.data ?? [];
  const tpl = templates.data?.items.find((t) => t.id === templateId);
  return (
    <section className="relayPanel" aria-label={tr("今日班务")}>
      <h2>{tr("今日班务")}</h2>
      <div className="relayFilters">
        <label>
          {tr("按状态筛选")}
          <select
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            aria-label={tr("按状态筛选")}
          >
            <option value="">{tr("全部")}</option>
            {[
              "draft",
              "assigned",
              "running",
              "needs_verification",
              "needs_evidence",
              "completed",
              "cancelled",
            ].map((s) => (
              <option key={s} value={s}>
                {taskStatus(s)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {templates.error && <Load error={templates.error} retry={refresh} />}
      {isTeacher(role) && templates.data && (
        <form
          className="relayForm"
          onChange={() => done(false)}
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              await submitNew("/classes/" + key(classId) + "/tasks", {
                template: templateId,
                ...(due ? { dueAt: new Date(due).toISOString() } : {}),
                ...(initial ? { assigneeId: initial } : {}),
                ...(title.trim() ? { title: title.trim() } : {}),
              });
              setTitle("");
              setDue("");
              setInitial("");
              done(true);
            });
          }}
        >
          <label>
            {tr("班务模板")}
            <select
              value={templateId}
              onChange={(e) => setTemplateId(e.target.value)}
              aria-label={tr("班务模板")}
            >
              {templates.data.items.map((t) => (
                <option key={t.id} value={t.id}>
                  {gatewayMessage(t.title)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {tr("任务标题")}
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={gatewayMessage(tpl?.title ?? "")}
              maxLength={80}
            />
          </label>
          <label>
            {tr("负责人")}
            <select
              value={initial}
              onChange={(e) => setInitial(e.target.value)}
            >
              <option value="">{tr("未分派")}</option>
              {detail.members.filter(available).map((m) => (
                <option key={m.id} value={m.id}>
                  {memberName(detail, m.id)} · {roleLabel(m.role)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {tr("截止时间（本地）")}
            <input
              type="datetime-local"
              value={due}
              onChange={(e) => setDue(e.target.value)}
            />
          </label>
          <button className="primary" disabled={busy || !tpl}>
            {tr("新建班务")}
          </button>
          {error && <p role="alert">{error}</p>}
          {created && <p role="status">{tr("班务已创建")}</p>}
        </form>
      )}
      <Load error={tasks.error} retry={refresh}>
        {tasks.data &&
          (list.length === 0 ? (
            <p className="relayEmpty">
              {filter
                ? tr("没有符合筛选条件的班务")
                : isTeacher(role)
                  ? tr("暂无待办班务")
                  : tr("等待教师分派班务。")}
            </p>
          ) : (
            <ul className="relayList">
              {list.map((t) => (
                <TaskCard
                  key={t.id + ":" + t.status + ":" + t.assigneeId}
                  classId={classId}
                  detail={detail}
                  role={role}
                  task={t}
                  refresh={refresh}
                />
              ))}
            </ul>
          ))}
      </Load>
    </section>
  );
}
