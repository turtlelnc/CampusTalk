import { tr } from "./i18n";
import { useCallback, useEffect, useRef, useState } from "react";
import { z } from "zod";
import { request, key, clientId } from "./api";
import { Load, useData, useWrite } from "./hooks";
import "./relay.css";

// CampusRelay 交棒前端：今日班务、规则反例对照、改进提案与交接卡、班级积分。
// 所有数据来自网关真实接口；视图与引擎共用 /relay/verify 同一实现。

const classSchema = z.looseObject({
  id: z.string(),
  name: z.string(),
  grade: z.string().nullable().optional(),
  timezone: z.string().optional(),
  myRole: z.string(),
});
type ClassInfo = z.infer<typeof classSchema>;

const memberSchema = z.looseObject({
  id: z.string(),
  userId: z.string(),
  role: z.string(),
  label: z.string().nullable().optional(),
  active: z.boolean(),
});
const detailSchema = z.looseObject({
  myMemberId: z.string().optional(),
  id: z.string(),
  name: z.string(),
  members: z.array(memberSchema),
});
type Detail = z.infer<typeof detailSchema>;

const stepSchema = z.looseObject({
  id: z.string(),
  label: z.string(),
  kind: z.string(),
  role: z.string(),
  manualMinutes: z.number(),
  operations: z.number(),
  control: z.boolean(),
});
const ruleSchema = z.looseObject({
  title: z.string(),
  template: z.string(),
  version: z.number(),
  goal: z.string(),
  policy: z.string(),
  steps: z.array(stepSchema),
  dependencies: z.array(z.array(z.string())).optional(),
  exceptions: z.array(z.string()),
  checks: z.array(z.looseObject({ op: z.string() })),
});

const templateSchema = z.looseObject({
  id: z.string(),
  title: z.string(),
  description: z.string(),
  roles: z.array(z.string()),
  defaultSteps: z.array(stepSchema).optional(),
});

const eventSchema = z.looseObject({
  seq: z.number(),
  type: z.string(),
  timestamp: z.string(),
  payload: z.unknown(),
});
const taskSchema = z.looseObject({
  revision: z.int().optional(),
  id: z.string(),
  title: z.string(),
  status: z.string(),
  template: z.string(),
  dueAt: z.string().nullable().optional(),
  assigneeId: z.string().nullable().optional(),
  payload: z.looseObject({ escalated: z.boolean().optional() }).optional(),
  events: z.array(eventSchema).optional(),
});
type TaskInfo = z.infer<typeof taskSchema>;

const metricsSchema = z.looseObject({
  total: z.number(),
  ok: z.number(),
  misplace: z.number(),
  misreject: z.number(),
  needs_evidence: z.number(),
  decided: z.number(),
  automaticCoverage: z.number(),
  accuracy: z.number().nullable(),
});
type Metrics = z.infer<typeof metricsSchema>;

const scenarioSchema = z.looseObject({
  id: z.string(),
  scans: z.array(z.string()),
  physical: z.array(z.string()),
  truth: z.boolean(),
});

const demo = z.looseObject({
  target: z.array(z.string()),
  flow: ruleSchema,
  rules: z.array(z.looseObject({ label: z.string(), rule: ruleSchema })),
  summary: z.record(
    z.string(),
    z.looseObject({ first169: metricsSchema, all181: metricsSchema }),
  ),
  twist: z.looseObject({ normal: scenarioSchema, abnormal: scenarioSchema }),
  counts: z.looseObject({ first169: z.number(), all181: z.number() }),
});
type Demo = z.infer<typeof demo>;

const verifySchema = z.looseObject({
  set: z.string(),
  total: z.number(),
  metrics: metricsSchema,
  counterexamples: z.array(
    z.looseObject({
      a: scenarioSchema,
      b: scenarioSchema,
      record: z.array(z.string()),
      hidden: z.array(z.string()),
      reason: z.string(),
      nextCheck: z.looseObject({ label: z.string(), burden: z.number() }),
    }),
  ),
  candidates: z.array(
    z.looseObject({
      label: z.string(),
      safe: z.boolean(),
      reason: z.string(),
      before: z.looseObject({ manualMinutes: z.number(), operations: z.number() }),
      after: z.looseObject({ manualMinutes: z.number(), operations: z.number() }),
    }),
  ),
  checkedRange: z.looseObject({ checked: z.number(), of: z.number(), note: z.string() }),
});
type VerifyResult = z.infer<typeof verifySchema>;

const proposalSchema = z.looseObject({
  revision: z.int().optional(),
  createdBy: z.string().optional(),
  id: z.string(),
  template: z.string(),
  title: z.string(),
  status: z.string(),
  candidate: ruleSchema,
  diff: z.looseObject({
    removed: z.array(z.string()),
    added: z.array(z.string()),
    minutesBefore: z.number(),
    minutesAfter: z.number(),
    verification: metricsSchema,
  }),
  rollback: z.unknown().optional(),
});
type Proposal = z.infer<typeof proposalSchema>;

const trialSchema = z.looseObject({
  id: z.string(),
  version: z.number(),
  groupLabel: z.string(),
  memberIds: z.array(z.string()),
  status: z.string(),
  startedAt: z.string().nullable(),
  endedAt: z.string().nullable(),
});

const handoverSchema = z.looseObject({
  proposalId: z.string(),
  title: z.string(),
  templateTitle: z.string(),
  purpose: z.string(),
  steps: z.array(stepSchema),
  exceptions: z.array(z.string()),
  help: z.looseObject({ hint: z.string() }),
  rollback: z.unknown(),
});
type Handover = z.infer<typeof handoverSchema>;

const benefitSchema = z.looseObject({
  status: z.string(),
  reasons: z.array(z.string()).optional(),
  originalMinutes: z.number().optional(),
  revisedMinutes: z.number().optional(),
  oneTimeMinutes: z.number().optional(),
  netMinutes: z.number().optional(),
  roleBurden: z
    .array(
      z.looseObject({
        role: z.string(),
        original: z.number(),
        revised: z.number(),
        delta: z.number(),
      }),
    )
    .optional(),
});
type Benefit = z.infer<typeof benefitSchema>;

const entrySchema = z.looseObject({
  id: z.string(),
  kind: z.string(),
  points: z.number(),
  recipientType: z.string(),
  recipientId: z.string(),
  reason: z.string(),
  status: z.string(),
  taskId: z.string().nullable().optional(),
  reversingOf: z.string().nullable().optional(),
  createdAt: z.string(),
});
const appealSchema = z.looseObject({
  id: z.string(),
  ledgerId: z.string(),
  claimantId: z.string(),
  reason: z.string(),
  status: z.string(),
  decision: z.string().nullable(),
  decidedAt: z.string().nullable(),
});
const pointsSchema = z.looseObject({
  persons: z.array(z.looseObject({ id: z.string(), points: z.number() })),
  groups: z.array(z.looseObject({ id: z.string(), points: z.number() })),
  public: z.number(),
  entries: z.array(entrySchema),
  appeals: z.array(appealSchema),
});
type PointsData = z.infer<typeof pointsSchema>;

const teacherRoles = ["HOMEROOM", "SUBJECT_TEACHER"];
const isTeacher = (role: string) => teacherRoles.includes(role);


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

function proposalStatus(s: string) {
  switch (s) {
    case "proposed":
      return tr("已提议");
    case "pending_approval":
      return tr("待审批");
    case "trial":
      return tr("验证中");
    case "pending_settlement":
      return tr("待结算");
    case "adopted":
      return tr("已采纳");
    case "rejected":
      return tr("已驳回");
    case "paused":
      return tr("已暂停");
    case "superseded":
      return tr("已替代");
    default:
      return s;
  }
}

function entryStatus(s: string) {
  switch (s) {
    case "pending":
      return tr("待审批");
    case "approved":
      return tr("已入账");
    case "rejected":
      return tr("已驳回");
    case "reversed":
      return tr("已冲正");
    case "disputed":
      return tr("争议中");
    default:
      return s;
  }
}

function kindLabel(k: string) {
  switch (k) {
    case "duty":
      return tr("履职分");
    case "improvement":
      return tr("改进分");
    case "verification":
      return tr("验证分");
    case "public":
      return tr("班级公共积分");
    default:
      return k;
  }
}

function roleLabel(r: string) {
  switch (r) {
    case "HOMEROOM":
      return tr("班主任");
    case "SUBJECT_TEACHER":
      return tr("任课教师");
    case "REP":
      return tr("课代表");
    case "MONITOR":
      return tr("值日班长");
    case "MEMBER":
      return tr("学生");
    default:
      return r;
  }
}

function memberName(detail: Detail, id?: string | null) {
  if (!id) return tr("未分派");
  const m = detail.members.find((x) => x.id === id);
  return m?.label || m?.userId?.slice(0, 6) || id;
}

function MetricsRow({ m }: { m: Metrics }) {
  return (
    <dl className="relayMetrics">
      <div>
        <dt>{tr("误放")}</dt>
        <dd>{m.misplace}</dd>
      </div>
      <div>
        <dt>{tr("误拒")}</dt>
        <dd>{m.misreject}</dd>
      </div>
      <div>
        <dt>{tr("需补证")}</dt>
        <dd>{m.needs_evidence}</dd>
      </div>
      <div>
        <dt>{tr("自动判定覆盖率")}</dt>
        <dd>{Math.round(m.automaticCoverage * 100)}%</dd>
      </div>
    </dl>
  );
}

interface TabProps {
  classId: string;
  detail: Detail;
  role: string;
  version: number;
  refresh: () => void;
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
  const [assignee, setAssignee] = useState(task.assigneeId ?? "");
  const [open, setOpen] = useState(false);
  const act = (body: object) =>
    run(async () => {
      await request(
        "/classes/" + key(classId) + "/tasks/" + key(task.id) + "/actions",
        z.looseObject({}),
        { ...body, expected_revision: task.revision },
      );
    });
  const assignedToMe = !!detail.myMemberId && task.assigneeId === detail.myMemberId;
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
            {tr("截止")} {task.dueAt.slice(0, 16).replace("T", " ")}
          </>
        )}
        {myMember && <> · {roleLabel(myMember.role)}</>}
      </p>
      <div className="relayActions">
        {isTeacher(role) && task.status === "draft" && (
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
                  .filter((m) => m.active)
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label || m.userId.slice(0, 6) + " · " + roleLabel(m.role)}
                    </option>
                  ))}
              </select>
            </label>
            <button
              className="primary"
              disabled={busy || !assignee}
              onClick={() => act({ action: "assign", assigneeId: assignee })}
            >
              {tr("分派")}
            </button>
          </>
        )}
        {assignedToMe && task.status === "assigned" && (
          <button className="primary" disabled={busy} onClick={() => act({ action: "start" })}>
            {tr("接班")}
          </button>
        )}
        {assignedToMe && (task.status === "running" || task.status === "needs_evidence") && (
          <>
            <button
              className="primary"
              disabled={busy}
              onClick={() => act({ action: "submit_evidence", evidence: { note: tr("已完成并提交") } })}
            >
              {task.status === "needs_evidence" ? tr("补充佐证并重新提交") : tr("提交佐证")}
            </button>
            {task.status === "running" && (
              <>
                <button
                  className="outlined"
                  disabled={busy}
                  onClick={() => act({ action: "report_issue", note: tr("执行中遇到问题") })}
                >
                  {tr("报告问题")}
                </button>
                <button
                  className="outlined"
                  disabled={busy}
                  onClick={() => act({ action: "request_help", note: tr("请求帮助") })}
                >
                  {tr("求助")}
                </button>
              </>
            )}
          </>
        )}
        {isTeacher(role) &&
          task.status === "needs_verification" && (
            <>
              <button
                className="primary"
                disabled={busy}
                onClick={() => act({ action: "verify", pass: true })}
              >
                {tr("核验通过")}
              </button>
              <button
                className="outlined"
                disabled={busy}
                onClick={() => act({ action: "verify", pass: false })}
              >
                {tr("需补证")}
              </button>
            </>
          )}
        {isTeacher(role) &&
          !["completed", "cancelled"].includes(task.status) && (
            <button className="outlined" disabled={busy} onClick={() => act({ action: "cancel", note: tr("教师取消") })}>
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
      {open && (
        <ol className="relayEvents">
          {(task.events ?? []).map((e) => (
            <li key={e.seq}>
              <span className="relayEventType">{e.type}</span> {e.timestamp.slice(0, 19).replace("T", " ")}
            </li>
          ))}
        </ol>
      )}
    </li>
  );
}

// Preserve an id after network failures only for an unchanged command.
function useCreation() {
  const pending = useRef<{ signature: string; id: string } | null>(null);
  return async (path: string, body: object) => {
    const signature = JSON.stringify([path,body]);
    if (pending.current?.signature !== signature)
      pending.current = { signature, id: clientId() };
    const result = await request(path, z.looseObject({ id: z.string() }), {
      ...body, client_request_id: pending.current.id,
    });
    pending.current = null;
    return result;
  };
}

function TasksTab({ classId, detail, role, version, refresh }: TabProps) {
  const submitNew = useCreation();
  const [filter, setFilter] = useState("");
  const [templateId, setTemplateId] = useState("cleaning-duty");
  const [title, setTitle] = useState("");
  const { run, busy, error } = useWrite(refresh);
  const templates = useData("relay-templates", version, (signal) =>
    request("/relay/templates", z.looseObject({ items: z.array(templateSchema) }), undefined, "GET", signal),
  );
  const tasks = useData(
    "relay-tasks:" + classId + ":" + filter,
    version,
    (signal) =>
      request(
        "/classes/" + key(classId) + "/tasks" + (filter ? "?status=" + filter : ""),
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
          <select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label={tr("按状态筛选")}>
            <option value="">{tr("全部")}</option>
            {["draft", "assigned", "running", "needs_verification", "needs_evidence", "completed", "cancelled"].map((s) => (
              <option key={s} value={s}>
                {taskStatus(s)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {isTeacher(role) && templates.data && (
        <form
          className="relayForm"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              await submitNew(
                "/classes/" + key(classId) + "/tasks",
                { template: templateId, ...(title.trim() ? { title: title.trim() } : {}) },
              );
              setTitle("");
            });
          }}
        >
          <label>
            {tr("班务模板")}
            <select value={templateId} onChange={(e) => setTemplateId(e.target.value)} aria-label={tr("班务模板")}>
              {templates.data.items.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </select>
          </label>
          <label>
            {tr("任务标题")}
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={tpl?.title ?? ""} maxLength={80} />
          </label>
          <button className="primary" disabled={busy}>
            {tr("新建班务")}
          </button>
          {problemText(error)}
        </form>
      )}
      {tpl && <p className="relayMeta">{tpl.description}</p>}
      <Load error={tasks.error} retry={refresh}>
        {list.length === 0 ? (
          <p className="relayEmpty">{tr("今天还没有班务。从模板开始创建，或等待教师分派。")}</p>
        ) : (
          <ul className="relayList">
            {list.map((t) => (
              <TaskCard key={t.id} classId={classId} detail={detail} role={role} task={t} refresh={refresh} />
            ))}
          </ul>
        )}
      </Load>
    </section>
  );
}

function problemText(error: string) {
  return error ? <p role="alert">{error}</p> : null;
}


function ScenarioGrid({
  title,
  physical,
  reference,
  truth,
}: {
  title: string;
  physical: string[];
  reference: string[];
  truth: boolean;
}) {
  return (
    <div className="relayScene">
      <h3>
        {title} <span className={"relayVerdict " + (truth ? "ok" : "bad")}>{truth ? tr("合格") : tr("不合格")}</span>
      </h3>
      <ol className="relaySlots" aria-label={title}>
        {physical.map((item, i) => {
          const diff = item !== reference[i];
          return (
            <li
              key={i}
              className={diff ? "slot diff" : "slot"}
              aria-label={
                diff
                  ? tr("第 {n} 格：正常为 {a}，异常变为 {b}")
                      .replace("{n}", String(i + 1))
                      .replace("{a}", reference[i])
                      .replace("{b}", item)
                  : tr("第 {n} 格：{item}").replace("{n}", String(i + 1)).replace("{item}", item)
              }
            >
              {item}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function RulesTab({ version }: TabProps) {
  const [ruleIndex, setRuleIndex] = useState(2);
  const [dataset, setDataset] = useState<"first169" | "all181">("all181");
  const [nonce, setNonce] = useState(0);
  const [showWhy, setShowWhy] = useState(false);
  const [showSteps, setShowSteps] = useState(false);
  const [verify, setVerify] = useState<VerifyResult | null>(null);
  const [verifyError, setVerifyError] = useState("");
  const [flowData, setFlowData] = useState<VerifyResult | null>(null);
  const demoData = useData("relay-demo", version, (signal) =>
    request("/relay/demo", demo, undefined, "GET", signal),
  );
  const rules = demoData.data?.rules ?? [];
  const rule = rules[ruleIndex]?.rule;
  const flow = demoData.data?.flow;
  useEffect(() => {
    if (!rule) return;
    const c = new AbortController();
    setVerify(null);
    setVerifyError("");
    request("/relay/verify", verifySchema, { rule, set: dataset }, "POST", c.signal)
      .then((r) => {
        if (!c.signal.aborted) setVerify(r);
      })
      .catch((e) => {
        if (!c.signal.aborted) setVerifyError(String((e as Error).message));
      });
    return () => c.abort();
  }, [rule, dataset, nonce]);
  useEffect(() => {
    if (!flow || !showSteps) return;
    const c = new AbortController();
    request("/relay/verify", verifySchema, { rule: flow, set: "all181" }, "POST", c.signal)
      .then((r) => {
        if (!c.signal.aborted) setFlowData(r);
      })
      .catch(() => undefined);
    return () => c.abort();
  }, [flow, showSteps]);
  if (!demoData.data) return <Load error={demoData.error} retry={() => undefined} />;
  const d: Demo = demoData.data;
  const normal = d.twist.normal;
  const abnormal = d.twist.abnormal;
  const selected = rules[ruleIndex];
  const summary = selected ? d.summary[selected.label]?.[dataset] : undefined;
  const counter = verify?.counterexamples?.[0];
  const diffItem = normal.physical.findIndex((x, i) => x !== abnormal.physical[i]);
  const normalItem = diffItem >= 0 ? normal.physical[diffItem] : "";
  const abnormalItem = diffItem >= 0 ? abnormal.physical[diffItem] : "";
  return (
    <section className="relayPanel" aria-label={tr("规则与反例")}>
      <h2>{tr("同一份记录，两种结果")}</h2>
      <p className="relayMeta">
        {tr("上方是同一份扫码记录，下方并排是两个场景的入柜实物。只有差异格被标出。")}
      </p>
      <div className="relayRecord">
        <h3>{tr("同一份扫码记录")}</h3>
        <ol className="relayChips" aria-label={tr("扫码记录")}>
          {normal.scans.map((s, i) => (
            <li key={i}>{s}</li>
          ))}
        </ol>
      </div>
      <div className="relayGrids">
        <ScenarioGrid title={tr("正常场景")} physical={normal.physical} reference={normal.physical} truth={normal.truth} />
        <ScenarioGrid
          title={tr("异常场景")}
          physical={abnormal.physical}
          reference={normal.physical}
          truth={abnormal.truth}
        />
      </div>
      {diffItem >= 0 && (
        <p className="relayExplain" role="status" aria-live="polite">
          {tr("扫码时")} {normalItem} {tr("正确，入柜时变为")} {abnormalItem}
        </p>
      )}
      <div className="relayControls">
        <fieldset className="relayRules">
          <legend>{tr("选择规则")}</legend>
          {rules.map((r, i) => (
            <label key={r.label} className="relayRadio">
              <input
                type="radio"
                name="relay-rule"
                checked={ruleIndex === i}
                onChange={() => setRuleIndex(i)}
              />
              <span>{r.label}</span>
            </label>
          ))}
        </fieldset>
        <div className="relaySeg" role="group" aria-label={tr("用例集")}>
          <button aria-pressed={dataset === "first169"} onClick={() => setDataset("first169")}>
            {tr("169 例")}
          </button>
          <button aria-pressed={dataset === "all181"} onClick={() => setDataset("all181")}>
            {tr("181 例")}
          </button>
        </div>
      </div>
      <div className="relayMetricsWrap">
        <MetricsRow m={(verify?.metrics ?? summary)!} />
        {flow && (
          <p className="relayMeta">
            {tr("当前流程人工时间")}：
            {flow.steps.reduce((n, s) => n + s.manualMinutes, 0)} {tr("人分钟")} · {tr("操作数")}：
            {flow.steps.reduce((n, s) => n + s.operations, 0)}
          </p>
        )}
      </div>
      {verifyError && <p role="alert">{verifyError}</p>}
      <div className="relayActions">
        <button className="outlined" aria-expanded={showWhy} onClick={() => setShowWhy(!showWhy)}>
          {tr("查看为何无法判断")}
        </button>
        <button className="outlined" disabled={ruleIndex === 3} onClick={() => setRuleIndex(3)}>
          {tr("把核验移到入柜时")}
        </button>
        <button className="primary" onClick={() => setNonce((n) => n + 1)}>
          {tr("重跑测试")}
        </button>
        <button className="outlined" aria-expanded={showSteps} onClick={() => setShowSteps(!showSteps)}>
          {tr("查看新旧步骤")}
        </button>
      </div>
      {showWhy && (
        <div className="relayNote">
          {counter ? (
            <>
              <p>
                <strong>{tr("为什么无法判断")}：</strong>
                {counter.reason}。
              </p>
              <p>
                {tr("能区分它们的下一项检查")}：{counter.nextCheck.label}（{tr("负担")} {counter.nextCheck.burden}）。
              </p>
            </>
          ) : (
            <p>{tr("当前规则在该用例集上没有不可区分的情形。")}</p>
          )}
        </div>
      )}
      {ruleIndex === 3 && (
        <p className="relayNote">
          {tr("该规则假定接收人已逐件核验最终实物；真实系统只有在接收人实际核实后才可取得这项证据。")}
        </p>
      )}
      {showSteps && (
        <div className="relayNote">
          <h3>{tr("新旧步骤")}</h3>
          {flow && (
            <ol className="relaySteps">
              {flow.steps.map((s) => (
                <li key={s.id}>
                  {s.label} · {s.role} · {s.manualMinutes} {tr("分钟")}
                  {s.control && <span className="relayFlag">{tr("不可删除")}</span>}
                </li>
              ))}
            </ol>
          )}
          {flowData?.candidates?.length ? (
            <ul className="relayCandidates">
              {flowData.candidates.map((c, i) => (
                <li key={i}>
                  <strong>{c.label}</strong>：{c.reason}
                  <span className="relayMeta">
                    {" "}
                    {c.before.manualMinutes} → {c.after.manualMinutes} {tr("人分钟")}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p>{tr("正在计算候选步骤…")}</p>
          )}
          <p className="relayMeta">
            {tr("试算与正式采用严格分开：任何规则改动都需要教师审批、两轮独立试行后才能采纳。")}
          </p>
        </div>
      )}
    </section>
  );
}


function ProposalCard({
  classId,
  detail,
  role,
  proposal,
  version,
  refresh,
}: {
  classId: string;
  detail: Detail;
  role: string;
  proposal: Proposal;
  version: number;
  refresh: () => void;
}) {
  const submitNew = useCreation();
  const { run, busy, error } = useWrite(refresh);
  const [open, setOpen] = useState(false);
  const [handover, setHandover] = useState<Handover | null>(null);
  const [benefit, setBenefit] = useState<Benefit | null>(null);
  const [group, setGroup] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [revisedMin, setRevisedMin] = useState("");
  const [originalMin, setOriginalMin] = useState("");
  const trials = useData(
    "relay-trials:" + proposal.id + ":" + version,
    version,
    (signal) =>
      request(
        "/classes/" + key(classId) + "/proposals/" + key(proposal.id) + "/trials",
        z.array(trialSchema),
        undefined,
        "GET",
        signal,
      ),
  );
  const transition = (status: string) =>
    run(async () => {
      await request(
        "/classes/" + key(classId) + "/proposals/" + key(proposal.id) + "/transition",
        z.looseObject({ id: z.string() }),
        { status, expected_revision: proposal.revision },
      );
    });
  const showHandover = () =>
    run(async () => {
      setHandover(
        await request(
          "/classes/" + key(classId) + "/proposals/" + key(proposal.id) + "/handover",
          handoverSchema,
          undefined,
          "GET",
        ),
      );
    });
  const loadBenefit = () =>
    run(async () => {
      setBenefit(
        await request(
          "/classes/" + key(classId) + "/benefit?proposalId=" + encodeURIComponent(proposal.id),
          benefitSchema,
          undefined,
          "GET",
        ),
      );
    });
  const teacher = isTeacher(role);
  return (
    <li className="relayProposal">
      <div className="relayTaskHead">
        <strong>{proposal.title}</strong>
        <span className={"relayStatus st-" + proposal.status}>{proposalStatus(proposal.status)}</span>
      </div>
      <p className="relayMeta">
        {tr("删除步骤")}：{proposal.diff.removed.join("、") || "—"} · {tr("人工时间")} {proposal.diff.minutesBefore} →{" "}
        {proposal.diff.minutesAfter} {tr("人分钟")} · 181 {tr("例误放")} {proposal.diff.verification.misplace}
      </p>
      <div className="relayActions">
        {proposal.status === "proposed" && (teacher || detail.members.some(m => m.id === detail.myMemberId && m.userId === proposal.createdBy)) && (
          <button className="primary" disabled={busy} onClick={() => transition("pending_approval")}>
            {tr("提交审批")}
          </button>
        )}
        {proposal.status === "pending_approval" && teacher && (
          <button className="primary" disabled={busy} onClick={() => transition("trial")}>
            {tr("批准试行")}
          </button>
        )}
        {proposal.status === "trial" && teacher && (
          <>
            <button className="primary" disabled={busy} onClick={() => transition("pending_settlement")}>
              {tr("提交结算")}
            </button>
            <button className="outlined" disabled={busy} onClick={() => transition("paused")}>
              {tr("暂停")}
            </button>
          </>
        )}
        {proposal.status === "paused" && teacher && (
          <button className="primary" disabled={busy} onClick={() => transition("trial")}>
            {tr("恢复试行")}
          </button>
        )}
        {proposal.status === "pending_settlement" && teacher && (
          <button className="primary" disabled={busy} onClick={() => transition("adopted")}>
            {tr("采纳")}
          </button>
        )}
        {["proposed", "pending_approval", "trial", "paused", "pending_settlement"].includes(proposal.status) &&
          teacher && (
            <button className="outlined" disabled={busy} onClick={() => transition("rejected")}>
              {tr("驳回")}
            </button>
          )}
        <button className="outlined" disabled={busy} onClick={showHandover}>
          {tr("查看接班卡")}
        </button>
        <button className="outlined" onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? tr("收起试行") : tr("试行与验收")}
        </button>
        {teacher && <button className="outlined" disabled={busy} onClick={loadBenefit}>
          {tr("核算净收益")}
        </button>}
      </div>
      {error && <p role="alert">{error}</p>}
      {handover && (
        <div className="relayNote relayCard">
          <h3>{tr("交接卡")} · {handover.templateTitle}</h3>
          <p>
            <strong>{tr("目的")}：</strong>
            {handover.purpose}
          </p>
          <ol className="relaySteps">
            {handover.steps.map((s) => (
              <li key={s.id}>
                {s.label} · {s.role}
                {s.control && <span className="relayFlag">{tr("不可删除")}</span>}
              </li>
            ))}
          </ol>
          <p>
            <strong>{tr("例外")}：</strong>
            {handover.exceptions.join("；")}
          </p>
          <p>
            <strong>{tr("求助")}：</strong>
            {handover.help.hint}
          </p>
        </div>
      )}
      {benefit && (
        <div className="relayNote">
          <h3>{tr("净收益核算")}</h3>
          {benefit.status === "complete" ? (
            <p>
              {tr("原流程")} {benefit.originalMinutes} − {tr("新流程")} {benefit.revisedMinutes} − {tr("一次性改造")}{" "}
              {benefit.oneTimeMinutes} = <strong>{benefit.netMinutes} {tr("人分钟")}</strong>
            </p>
          ) : (
            <p>{tr("待补证")}：{(benefit.reasons ?? []).join("；")}</p>
          )}
          {!!benefit.roleBurden?.length && (
            <ul className="relayCandidates">
              {benefit.roleBurden.map((r) => (
                <li key={r.role}>
                  {r.role}：{r.original} → {r.revised} {tr("分钟")}（{r.delta >= 0 ? "+" : ""}{r.delta}）
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {open && (
        <div className="relayNote">
          <h3>{tr("试行与验收")}</h3>
          <ul className="relayCandidates">
            {(trials.data ?? []).map((t) => (
              <li key={t.id}>
                {tr("第 {n} 轮").replace("{n}", String(t.version))} · {t.groupLabel} · {t.status} · {tr("成员")}{" "}
                {t.memberIds.map((id) => memberName(detail, id)).join("、")}
              </li>
            ))}
          </ul>
          {teacher && proposal.status === "trial" && (
            <form
              className="relayForm"
              onSubmit={(e) => {
                e.preventDefault();
                void run(async () => {
                  await submitNew(
                    "/classes/" + key(classId) + "/proposals/" + key(proposal.id) + "/trials",
                    { groupLabel: group.trim(), memberIds: picked },
                  );
                  setGroup("");
                  setPicked([]);
                });
              }}
            >
              <label>
                {tr("小组名称")}
                <input value={group} onChange={(e) => setGroup(e.target.value)} required maxLength={80} />
              </label>
              <fieldset>
                <legend>{tr("小组成员")}</legend>
                {detail.members.map((m) => (
                  <label key={m.id} className="relayRadio">
                    <input
                      type="checkbox"
                      checked={picked.includes(m.id)}
                      onChange={(e) =>
                        setPicked(e.target.checked ? [...picked, m.id] : picked.filter((x) => x !== m.id))
                      }
                    />
                    <span>{m.label || m.userId.slice(0, 6)}</span>
                  </label>
                ))}
              </fieldset>
              <button className="primary" disabled={busy || !group.trim() || !picked.length}>
                {tr("新建试行")}
              </button>
            </form>
          )}
          {teacher && proposal.status === "trial" && (trials.data ?? []).some((t) => !["completed", "invalid"].includes(t.status)) && (
            <form
              className="relayForm"
              onSubmit={(e) => {
                e.preventDefault();
                const trial = (trials.data ?? []).find((t) => !["completed", "invalid"].includes(t.status));
                if (!trial) return;
                const rev = Number(revisedMin),
                  orig = Number(originalMin);
                void run(async () => {
                  await request(
                    "/classes/" + key(classId) + "/proposals/" + key(proposal.id) + "/trials/" + key(trial.id) + "/complete",
                    z.looseObject({ id: z.string() }),
                    {
                      efforts: [{ person: "验证组", start: 0, end: rev * 60000, role: "值日组" }],
                      original: [{ person: "原流程", start: 0, end: orig * 60000, role: "值日组" }],
                      independent: { valid: true, helpRequested: false },
                    },
                  );
                  setRevisedMin("");
                  setOriginalMin("");
                });
              }}
            >
              <label>
                {tr("本轮新流程人分钟")}
                <input
                  type="number"
                  min={1}
                  value={revisedMin}
                  onChange={(e) => setRevisedMin(e.target.value)}
                  required
                />
              </label>
              <label>
                {tr("原流程人分钟")}
                <input
                  type="number"
                  min={1}
                  value={originalMin}
                  onChange={(e) => setOriginalMin(e.target.value)}
                  required
                />
              </label>
              <button className="primary" disabled={busy || !revisedMin || !originalMin}>
                {tr("完成一轮试行")}
              </button>
            </form>
          )}
        </div>
      )}
    </li>
  );
}

function ProposalsTab({ classId, detail, role, version, refresh }: TabProps) {
  const submitNew = useCreation();
  const [title, setTitle] = useState("");
  const [removeStep, setRemoveStep] = useState("");
  const { run, busy, error } = useWrite(refresh);
  const proposals = useData(
    "relay-proposals:" + classId,
    version,
    (signal) =>
      request(
        "/classes/" + key(classId) + "/proposals",
        z.array(proposalSchema),
        undefined,
        "GET",
        signal,
      ),
  );
  const active = useData(
    "relay-rule:" + classId,
    version,
    (signal) =>
      request(
        "/classes/" + key(classId) + "/rules?template=equipment-return",
        z.looseObject({ saved: z.boolean(), rule: ruleSchema, version: z.number() }),
        undefined,
        "GET",
        signal,
      ),
  );
  const rule = active.data?.rule;
  const removable = (rule?.steps ?? []).filter((s) => !s.control);
  const create = () =>
    run(async () => {
      if (!rule) return;
      const candidate = {
        ...rule,
        title: title.trim(),
        steps: rule.steps.filter((s) => s.id !== (removeStep || removable[0]?.id)),
      };
      await submitNew(
        "/classes/" + key(classId) + "/proposals",
        { template: "equipment-return", title: title.trim(), candidate },
      );
      setTitle("");
    });
  return (
    <section className="relayPanel" aria-label={tr("改进与交接")}>
      <h2>{tr("改进与交接")}</h2>
      <p className="relayMeta">{tr("学生或教师都可以提出改进；模型与提案都不能改变生效规则，须教师审批并两轮独立试行。")}</p>
      {rule && (
        <form
          className="relayForm"
          onSubmit={(e) => {
            e.preventDefault();
            void create();
          }}
        >
          <label>
            {tr("提案标题")}
            <input value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={80} placeholder={tr("例如：每次扫码后不再抄一遍清单")} />
          </label>
          <label>
            {tr("要删除的步骤")}
            <select value={removeStep} onChange={(e) => setRemoveStep(e.target.value)} aria-label={tr("要删除的步骤")}>
              {removable.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
          <button className="primary" disabled={busy || !title.trim()}>
            {tr("提出改进")}
          </button>
          {problemText(error)}
        </form>
      )}
      <Load error={proposals.error} retry={refresh}>
        {(proposals.data ?? []).length === 0 ? (
          <p className="relayEmpty">{tr("还没有改进提案。从上方提出第一条。")}</p>
        ) : (
          <ul className="relayList">
            {(proposals.data ?? []).map((p) => (
              <ProposalCard
                key={p.id}
                classId={classId}
                detail={detail}
                role={role}
                proposal={p}
                version={version}
                refresh={refresh}
              />
            ))}
          </ul>
        )}
      </Load>
    </section>
  );
}


function PointsPanel({ classId, detail, role, version, refresh }: TabProps) {
  const { run, busy, error } = useWrite(refresh);
  const [kind, setKind] = useState("duty");
  const [recipientType, setRecipientType] = useState("person");
  const [recipientId, setRecipientId] = useState("");
  const [reason, setReason] = useState("");
  const [appealReason, setAppealReason] = useState("");
  const [taskId, setTaskId] = useState("");
  const [proposalId, setProposalId] = useState("");
  const [ruleVersion, setRuleVersion] = useState("");
  const [trialId, setTrialId] = useState("");
  const [eventRef, setEventRef] = useState("");
  const points = useData(
    "relay-points:" + classId,
    version,
    (signal) =>
      request("/classes/" + key(classId) + "/points", pointsSchema, undefined, "GET", signal),
  );
  const pointTasks = useData(
    "relay-point-tasks:" + classId,
    version,
    (signal) =>
      request(
        "/classes/" + key(classId) + "/tasks?status=completed",
        z.array(taskSchema),
        undefined,
        "GET",
        signal,
      ),
  );
  const pointProposals = useData(
    "relay-point-proposals:" + classId,
    version,
    (signal) =>
      request(
        "/classes/" + key(classId) + "/proposals",
        z.array(proposalSchema),
        undefined,
        "GET",
        signal,
      ),
  );
  const data: PointsData | undefined = points.data;
  const teacher = isTeacher(role);
  // 按积分类型要求对应引用：履职需已完成班务；改进需提案；验证需试行与依据引用；公共积分需规则版本与目标引用。
  const refsReady =
    kind === "duty"
      ? !!taskId
      : kind === "improvement"
        ? !!proposalId
        : kind === "verification"
          ? !!trialId.trim() && !!eventRef.trim()
          : !!ruleVersion.trim() && !!eventRef.trim();
  const settle = () =>
    run(async () => {
      const payload: Record<string, string> = {
        kind,
        recipientType,
        recipientId: recipientType === "class" ? classId : recipientId.trim(),
        reason: reason.trim(),
      };
      if (kind === "duty") payload.taskId = taskId;
      if (kind === "improvement") payload.proposalId = proposalId;
      if (kind === "verification") {
        payload.trialId = trialId.trim();
        payload.eventRef = eventRef.trim();
      }
      if (kind === "public") {
        payload.ruleVersion = ruleVersion.trim();
        payload.eventRef = eventRef.trim();
      }
      await request(
        "/classes/" + key(classId) + "/points/settle",
        z.looseObject({ id: z.string() }),
        payload,
      );
      setReason("");
      setRecipientId("");
    });
  const review = (entryId: string, approve: boolean) =>
    run(async () => {
      await request(
        "/classes/" + key(classId) + "/points/" + key(entryId) + "/review",
        z.looseObject({ id: z.string() }),
        { approve },
      );
    });
  const appeal = (entryId: string) =>
    run(async () => {
      await request(
        "/classes/" + key(classId) + "/points/" + key(entryId) + "/appeal",
        z.looseObject({ id: z.string() }),
        { reason: appealReason.trim() || tr("我对这条积分有异议") },
      );
    });
  const decide = (appealId: string, decision: "upheld" | "rejected") =>
    run(async () => {
      await request(
        "/classes/" + key(classId) + "/points/appeals/" + key(appealId) + "/decide",
        z.looseObject({ id: z.string() }),
        { decision, reason: decision === "upheld" ? tr("申诉成立") : tr("申诉驳回") },
      );
    });
  return (
    <section className="relayPanel" aria-label={tr("班级积分")}>
      <h2>{tr("班级积分")}</h2>
      <p className="relayMeta">
        {tr("班务协作积分单设账本，与德育分分开；已入账记录不可删除，纠错只做追加冲正。")}
      </p>
      <Load error={points.error} retry={refresh}>
        {data && (
          <>
            <div className="relayTotals">
              <div>
                <span>{tr("班级公共积分")}</span>
                <strong>{data.public}</strong>
              </div>
              <div>
                <span>{tr("个人")}</span>
                <strong>
                  {data.persons.length} {tr("人")}
                </strong>
              </div>
              <div>
                <span>{tr("小组")}</span>
                <strong>
                  {data.groups.length} {tr("个")}
                </strong>
              </div>
            </div>
            {!!data.persons.length && (
              <ul className="relayCandidates">
                {data.persons.map((p) => (
                  <li key={p.id}>
                    {memberName(detail, detail.members.find((m) => m.userId === p.id)?.id) || p.id}：{p.points} {tr("分")}
                  </li>
                ))}
              </ul>
            )}
            {teacher && (
              <form
                className="relayForm"
                onSubmit={(e) => {
                  e.preventDefault();
                  void settle();
                }}
              >
                <label>
                  {tr("积分类型")}
                  <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label={tr("积分类型")}>
                    {["duty", "improvement", "verification", "public"].map((k) => (
                      <option key={k} value={k}>
                        {kindLabel(k)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {tr("接收对象")}
                  <select value={recipientType} onChange={(e) => setRecipientType(e.target.value)} aria-label={tr("接收对象")}>
                    <option value="person">{tr("个人")}</option>
                    <option value="group">{tr("小组")}</option>
                    <option value="class">{tr("班级")}</option>
                  </select>
                </label>
                <label>
                  {tr("对象标识")}
                  {recipientType === "class" ? <span>{detail.name}</span> : recipientType === "person" ? (
                    <select
                      value={recipientId}
                      onChange={(e) => setRecipientId(e.target.value)}
                      aria-label={tr("对象标识")}
                    >
                      <option value="">{tr("请选择")}</option>
                      {detail.members
                        .filter((m) => m.active)
                        .map((m) => (
                          <option key={m.id} value={m.userId}>
                            {m.label || m.userId.slice(0, 6)} · {roleLabel(m.role)}
                          </option>
                        ))}
                    </select>
                  ) : (
                    <input
                      value={recipientId}
                      onChange={(e) => setRecipientId(e.target.value)}
                      required
                      placeholder={tr("成员或小组的编号")}
                    />
                  )}
                </label>
                {kind === "duty" && (
                  <label>
                    {tr("关联班务")}
                    <select value={taskId} onChange={(e) => setTaskId(e.target.value)} aria-label={tr("关联班务")}>
                      <option value="">{tr("请选择")}</option>
                      {(pointTasks.data ?? []).map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.title}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {kind === "improvement" && (
                  <label>
                    {tr("关联提案")}
                    <select value={proposalId} onChange={(e) => setProposalId(e.target.value)} aria-label={tr("关联提案")}>
                      <option value="">{tr("请选择")}</option>
                      {(pointProposals.data ?? []).map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.title} · {proposalStatus(p.status)}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {kind === "verification" && (
                  <>
                    <label>
                      {tr("关联试行编号")}
                      <input
                        value={trialId}
                        onChange={(e) => setTrialId(e.target.value)}
                        required
                        placeholder={tr("例如：已验证的试行编号")}
                      />
                    </label>
                    <label>
                      {tr("验证依据引用")}
                      <input
                        value={eventRef}
                        onChange={(e) => setEventRef(e.target.value)}
                        required
                        placeholder={tr("例如：独立复现记录或反例编号")}
                      />
                    </label>
                  </>
                )}
                {kind === "public" && (
                  <>
                    <label>
                      {tr("规则版本")}
                      <input value={ruleVersion} onChange={(e) => setRuleVersion(e.target.value)} required />
                    </label>
                    <label>
                      {tr("公共目标引用")}
                      <input value={eventRef} onChange={(e) => setEventRef(e.target.value)} required />
                    </label>
                  </>
                )}
                <label>
                  {tr("入账原因")}
                  <input value={reason} onChange={(e) => setReason(e.target.value)} required placeholder={tr("例如：值日经核验完成")} />
                </label>
                <button
                  className="primary"
                  disabled={busy || (recipientType !== "class" && !recipientId.trim()) || !reason.trim() || !refsReady}
                >
                  {tr("登记待审积分")}
                </button>
                {problemText(error)}
              </form>
            )}
            <h3>{tr("积分流水")}</h3>
            {data.entries.length === 0 ? (
              <p className="relayEmpty">{tr("还没有积分记录。")}</p>
            ) : (
              <ul className="relayList">
                {data.entries.map((e) => (
                  <li key={e.id} className="relayEntry">
                    <div className="relayTaskHead">
                      <strong>
                        {kindLabel(e.kind)} {e.points >= 0 ? "+" : ""}
                        {e.points}
                      </strong>
                      <span className={"relayStatus st-" + e.status}>{entryStatus(e.status)}</span>
                    </div>
                    <p className="relayMeta">
                      {e.recipientType === "class" ? tr("班级") : e.recipientType === "group" ? tr("小组") : tr("个人")} · {e.recipientId} · {e.reason}
                    </p>
                    <div className="relayActions">
                      {teacher && e.status === "pending" && (
                        <>
                          <button className="primary" disabled={busy} onClick={() => review(e.id, true)}>
                            {tr("审核通过")}
                          </button>
                          <button className="outlined" disabled={busy} onClick={() => review(e.id, false)}>
                            {tr("驳回")}
                          </button>
                        </>
                      )}
                      {e.status === "approved" && !e.reversingOf && !points.data?.appeals.some(a => a.ledgerId === e.id) && (
                        <>
                          <input
                            className="relayInlineInput"
                            value={appealReason}
                            onChange={(ev) => setAppealReason(ev.target.value)}
                            placeholder={tr("申诉理由")}
                            aria-label={tr("申诉理由")}
                          />
                          <button className="outlined" disabled={busy} onClick={() => appeal(e.id)}>
                            {tr("申诉")}
                          </button>
                        </>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {data.appeals.length > 0 && (
              <>
                <h3>{tr("申诉处理")}</h3>
                <ul className="relayList">
                  {data.appeals.map((a) => (
                    <li key={a.id} className="relayEntry">
                      <p className="relayMeta">
                        {a.reason} · {a.status === "open" ? tr("待处理") : a.decision === "upheld" ? tr("申诉成立") : tr("申诉驳回")}
                      </p>
                      {teacher && a.status === "open" && (
                        <div className="relayActions">
                          <button className="primary" disabled={busy} onClick={() => decide(a.id, "upheld")}>
                            {tr("申诉成立")}
                          </button>
                          <button className="outlined" disabled={busy} onClick={() => decide(a.id, "rejected")}>
                            {tr("申诉驳回")}
                          </button>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
        )}
      </Load>
    </section>
  );
}

type RelayTab = "tasks" | "rules" | "proposals" | "points";

export function Relay({
  initialTab = "tasks",
  canCreateClass = false,
}: {
  initialTab?: RelayTab;
  canCreateClass?: boolean;
}) {
  const [version, bump] = useState(0);
  const refresh = useCallback(() => bump((n) => n + 1), []);
  const [classId, setClassId] = useState("");
  const [tab, setTab] = useState<RelayTab>(initialTab);
  const [className, setClassName] = useState("");
  const { run, busy, error } = useWrite(refresh);
  const classes = useData("relay-classes", version, (signal) =>
    request("/classes", z.array(classSchema), undefined, "GET", signal),
  );
  useEffect(() => {
    if (!classId && classes.data && classes.data.length) setClassId(classes.data[0].id);
  }, [classes.data, classId]);
  const detail = useData(
    "relay-class:" + classId,
    version,
    (signal) =>
      classId
        ? request("/classes/" + key(classId), detailSchema, undefined, "GET", signal)
        : Promise.resolve({ id: "", name: "", members: [] }),
  );
  const current: ClassInfo | undefined = classes.data?.find((c) => c.id === classId) ?? classes.data?.[0];
  const role = current?.myRole ?? "MEMBER";
  const tabs: { id: RelayTab; label: string }[] = [
    { id: "tasks", label: tr("今日班务") },
    { id: "rules", label: tr("规则与反例") },
    { id: "proposals", label: tr("改进与交接") },
    { id: "points", label: tr("班级积分") },
  ];
  const props: TabProps | undefined =
    classId && detail.data ? { classId, detail: detail.data, role, version, refresh } : undefined;
  return (
    <div className="relay">
      <div className="relayTop">
        <label>
          {tr("当前班级")}
          <select value={classId} onChange={(e) => setClassId(e.target.value)} aria-label={tr("当前班级")}>
            {(classes.data ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} · {roleLabel(c.myRole)}
              </option>
            ))}
          </select>
        </label>
        {current && (
          <span className="relayMeta">
            {tr("我的角色")}：{roleLabel(role)} · {tr("学校时区")} {current.timezone ?? "Asia/Shanghai"}
          </span>
        )}
      </div>
      <Load error={classes.error} retry={refresh}>
        {classes.data && classes.data.length === 0 && (
          <section className="relayPanel">
            <h2>{tr("还没有班级")}</h2>
            <p className="relayMeta">{tr("由教师创建班级并加入成员，学生只接触获授权的班级任务与轮值。")}</p>
            {canCreateClass && (
              <form
                className="relayForm"
                onSubmit={(e) => {
                  e.preventDefault();
                  void run(async () => {
                    const created = await request(
                      "/classes",
                      z.looseObject({ id: z.string() }),
                      { name: className.trim() },
                    );
                    setClassName("");
                    setClassId(created.id);
                  });
                }}
              >
                <label>
                  {tr("班级名称")}
                  <input value={className} onChange={(e) => setClassName(e.target.value)} required maxLength={80} placeholder={tr("例如：八年级二班")} />
                </label>
                <button className="primary" disabled={busy || !className.trim()}>
                  {tr("创建班级")}
                </button>
                {problemText(error)}
              </form>
            )}
          </section>
        )}
      </Load>
      {classId && (
        <>
          <div className="relayTabs" role="tablist" aria-label={tr("班务与交棒")}>
            {tabs.map((t) => (
              <button
                key={t.id}
                role="tab"
                id={"relay-tab-" + t.id}
                aria-selected={tab === t.id}
                aria-controls={"relay-panel-" + t.id}
                className={tab === t.id ? "on" : ""}
                onClick={() => setTab(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>
          {tab !== "rules" && !props && <p role="status">{tr("加载中…")}</p>}
          {tab !== "rules" && props && (
            <div role="tabpanel" id={"relay-panel-" + tab} aria-labelledby={"relay-tab-" + tab}>
              {tab === "tasks" && <TasksTab {...props} />}
              {tab === "proposals" && <ProposalsTab {...props} />}
              {tab === "points" && <PointsPanel {...props} />}
            </div>
          )}
          {tab === "rules" && (
            <div role="tabpanel" id="relay-panel-rules" aria-labelledby="relay-tab-rules">
              <RulesTab
                classId={classId}
                detail={detail.data ?? { id: "", name: "", members: [] }}
                role={role}
                version={version}
                refresh={refresh}
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}

