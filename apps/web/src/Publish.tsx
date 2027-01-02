import { useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { z } from "zod";
import * as c from "../../../packages/contracts/src/learning";
import { key, request } from "./api";
import { Modal } from "./Editor";
import { useWrite } from "./hooks";
import { locale, tr } from "./i18n";
import { useCreation } from "./relay-data";

type Draft = c.Draft;
type FeedProps = { data: c.Feed; base: string; close: () => void };
const linkLabels = {
  invited: "等待绑定",
  active: "已绑定",
  expired: "已过期",
  revoked: "已解除",
} as const;
const dateTime = (value: string) =>
  new Date(value).toLocaleString(locale(), {
    dateStyle: "medium",
    timeStyle: "short",
  });

function localTime(date: Date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
}

export function Provision({
  close,
  refresh,
}: {
  close: () => void;
  refresh: () => void;
}) {
  const action = useWrite(refresh);
  return (
    <Modal title={tr("添加校园账号")} close={() => { if (!action.busy) close(); }}>
      <form
        className="learningForm"
        onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          void action.run(async () => {
            await request("/learning/accounts", z.object({ id: z.string() }), {
              username: String(form.get("username")).trim(),
              password: form.get("password"),
              role: form.get("role"),
            });
            close();
          });
        }}
      >
        <label>
          {tr("账号类型")}
          <select name="role">
            <option value="STUDENT">{tr("学生")}</option>
            <option value="PARENT">{tr("家长")}</option>
          </select>
        </label>
        <label>
          {tr("账号")}
          <input
            name="username"
            required
            maxLength={100}
            pattern="[A-Za-z0-9_\\-]+"
            autoComplete="off"
          />
        </label>
        <label>
          {tr("初始密码")}
          <input
            name="password"
            type="password"
            required
            minLength={12}
            maxLength={256}
            autoComplete="new-password"
          />
        </label>
        <p>{tr("请通过私密渠道向本人发放初始密码。")}</p>
        <footer>
          <button className="primary" disabled={action.busy}>
            {tr("添加校园账号")}
          </button>
        </footer>
        {action.error && <p role="alert">{action.error}</p>}
      </form>
    </Modal>
  );
}

export function Relationships({
  data,
  base,
  close,
  refresh,
}: FeedProps & { refresh: () => void }) {
  const [invite, setInvite] = useState<z.infer<typeof c.invitation>>();
  const [target, setTarget] = useState<z.infer<typeof c.familyLink>>();
  const action = useWrite(refresh);
  return (
    <Modal title={tr("家长绑定")} close={() => { if (!action.busy) close(); }}>
      {target ? (
        <div className="learningForm">
          <p>
            {tr("解除绑定")} · {target.studentName} · {target.parentName}
          </p>
          <footer>
            <button onClick={() => setTarget(undefined)} disabled={action.busy}>
              {tr("取消")}
            </button>
            <button
              className="primary"
              disabled={action.busy}
              onClick={() =>
                void action.run(async () => {
                  await request(
                    "/learning/links/" + key(target.id) + "/revoke",
                    c.actionResult,
                    { expected_revision: target.revision },
                  );
                  if (invite?.id === target.id) setInvite(undefined);
                  setTarget(undefined);
                })
              }
            >
              {tr("确认解除")}
            </button>
          </footer>
        </div>
      ) : (
        <>
          {data.students.length > 0 && (
            <form
              className="learningForm"
              onSubmit={(event) => {
                event.preventDefault();
                const form = new FormData(event.currentTarget);
                void action.run(async () => {
                  const result = await request(base + "/invite", c.invitation, {
                    studentId: form.get("studentId"),
                    parentUsername: String(form.get("parentUsername")).trim(),
                    verified: form.get("verified") === "on",
                  });
                  setInvite(result);
                });
              }}
            >
              <label>
                {tr("学生")}
                <select name="studentId" required>
                  {data.students.map((student) => (
                    <option key={student.id} value={student.id}>
                      {student.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {tr("家长账号")}
                <input
                  name="parentUsername"
                  required
                  maxLength={100}
                  autoComplete="off"
                />
              </label>
              <label className="check">
                <input type="checkbox" required name="verified" />
                {tr("我已按学校流程核验监护关系和接收账号")}
              </label>
              <footer>
                <button className="primary" disabled={action.busy}>
                  {tr("生成一次性邀请码")}
                </button>
              </footer>
            </form>
          )}
          {invite && (
            <div className="learningInvite" role="status">
              <p>{tr("请私下向已核验的家长交付此邀请码。")}</p>
              <code>{invite.code}</code>
              <p>
                {tr("有效期至")} · {dateTime(invite.expiresAt)}
              </p>
            </div>
          )}
          <ul className="learningLinks">
            {data.links.map((link) => (
              <li key={link.id}>
                <span>
                  {link.studentName} · {link.parentName} ·{" "}
                  {tr(linkLabels[link.state])}
                </span>
                {(link.state === "active" || link.state === "invited") && (
                  <button
                    disabled={action.busy}
                    onClick={() => {
                      action.clearError();
                      setTarget(link);
                    }}
                  >
                    {tr("解除绑定")}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      {action.error && <p role="alert">{action.error}</p>}
    </Modal>
  );
}

function HomeworkImport({
  base,
  choose,
}: {
  base: string;
  choose: (
    source: Extract<Draft["source"], { kind: "MSH" }>,
    question: string,
    topic: string,
  ) => void;
}) {
  const [assignments, setAssignments] =
    useState<z.infer<typeof c.learningClass>[]>();
  const [assignment, setAssignment] = useState("");
  const [homework, setHomework] = useState<z.infer<typeof c.homework>>();
  const action = useWrite(() => {});
  return (
    <details className="learningImport">
      <summary>{tr("从 MSH 选择题目")}</summary>
      <button
        type="button"
        disabled={action.busy}
        onClick={() =>
          void action.run(async () => {
            const result = await request(
              base + "/homework",
              z.object({ items: z.array(c.learningClass) }),
            );
            setAssignments(result.items);
          })
        }
      >
        {tr("加载作业")}
      </button>
      {assignments &&
        (assignments.length ? (
          <>
            <label>
              {tr("作业")}
              <select
                value={assignment}
                disabled={action.busy}
                onChange={(event) => {
                  const id = event.target.value;
                  setAssignment(id);
                  setHomework(undefined);
                  if (id)
                    void action.run(async () =>
                      setHomework(
                        await request(
                          base + "/homework?assignmentId=" + key(id),
                          c.homework,
                        ),
                      ),
                    );
                }}
              >
                <option value="">{tr("请选择")}</option>
                {assignments.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
            {homework && (
              <label>
                {tr("题目")}
                <select
                  value=""
                  onChange={(event) => {
                    const question = homework.questions.find(
                      ({ number }) => String(number) === event.target.value,
                    );
                    if (question)
                      choose(
                        {
                          kind: "MSH",
                          assignmentId: homework.id,
                          number: question.number,
                          revision: homework.revision,
                        },
                        question.prompt,
                        question.topic,
                      );
                  }}
                >
                  <option value="">{tr("请选择")}</option>
                  {homework.questions.map(({ number, prompt }) => (
                    <option key={number} value={number}>
                      {number} · {prompt.slice(0, 90)}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </>
        ) : (
          <p>{tr("未找到可用作业")}</p>
        ))}
      {action.error && <p role="alert">{action.error}</p>}
    </details>
  );
}

const noteFields = [
  ["teacherNote", "教师内部记录"],
  ["studentNote", "学生行动建议"],
  ["familyNote", "家庭支持建议"],
] as const;

export function Composer({
  data,
  base,
  close,
  saved,
  previous,
}: FeedProps & {
  saved: () => void;
  previous?: z.infer<typeof c.teacherView>;
}) {
  const original = previous?.draft;
  const [imported, setImported] = useState<{
    source: Extract<Draft["source"], { kind: "MSH" }>;
    question: string;
    topic: string;
  }>();
  const [confirm, setConfirm] = useState<{
    draft: Draft;
    view: z.infer<typeof c.preview>;
  }>();
  const [validation, setValidation] = useState("");
  const preview = useWrite(() => {});
  const publish = useWrite(() => {});
  const create = useCreation();
  const previewTitle = useRef<HTMLHeadingElement>(null);
  const previewButton = useRef<HTMLButtonElement>(null);
  const alert = useRef<HTMLParagraphElement>(null);
  const publishAlert = useRef<HTMLParagraphElement>(null);
  const reloadSource = useWrite(() => {});
  useLayoutEffect(() => {
    if (confirm) previewTitle.current?.focus();
  }, [confirm]);
  useLayoutEffect(() => {
    if (validation || preview.error || reloadSource.error) alert.current?.focus();
  }, [validation, preview.error, reloadSource.error]);
  useLayoutEffect(() => {
    if (publish.error) publishAlert.current?.focus();
  }, [publish.error]);
  const busy = preview.busy || publish.busy || reloadSource.busy;
  const source = imported?.source ?? original?.source;

  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setValidation("");
    publish.clearError();
    const form = new FormData(event.currentTarget);
    const value = (name: string) => String(form.get(name) ?? "").trim();
    const exercise = (type: "original" | "variant") => ({
      question: value(type),
      answer: value(type + "Answer") || undefined,
    });
    const time = new Date(value("nextUpdate"));
    if (!Number.isFinite(time.getTime()) || time.getTime() <= Date.now()) {
      setValidation(tr("请选择未来的反馈时间。"));
      return;
    }
    const parsed = c.draft.safeParse({
      source:
        source?.kind === "MSH"
          ? source
          : { kind: "manual", reference: value("reference") },
      replaces: previous?.id,
      title: value("title"),
      topic: value("topic"),
      studentIds: form.getAll("studentId"),
      original: exercise("original"),
      variant: exercise("variant"),
      hints: [value("hint1"), value("hint2")],
      teacherNote: value("teacherNote"),
      studentNote: value("studentNote"),
      familyNote: value("familyNote"),
      nextUpdate: time.toISOString(),
    });
    if (!parsed.success) {
      setValidation(
        tr(
          "请检查必填内容、接收学生和不同的变式题。自动核验答案仅支持十进制数。",
        ),
      );
      return;
    }
    void preview.run(async () => {
      setConfirm({
        draft: parsed.data,
        view: await request(base + "/preview", c.preview, parsed.data),
      });
    });
  }

  return (
    <Modal
      title={tr(previous ? "更正反馈" : "发布反馈")}
      close={() => {
        if (!busy) close();
      }}
    >
      <form className="learningForm" onSubmit={review} hidden={!!confirm}>
        <fieldset disabled={busy}>
          {!original && (
            <HomeworkImport
              base={base}
              choose={(source, question, topic) =>
                setImported({ source, question, topic })
              }
            />
          )}
          {previous && source?.kind === "MSH" && (
            <button
              type="button"
              onClick={() =>
                void reloadSource.run(async () => {
                  const homework = await request(
                    base + "/homework?assignmentId=" + key(source.assignmentId),
                    c.homework,
                  );
                  const question = homework.questions.find(
                    (entry) => entry.number === source.number,
                  );
                  if (!question) {
                    setValidation(tr("来源题目已不可用。"));
                    return;
                  }
                  setValidation("");
                  setImported({
                    source: { ...source, revision: homework.revision },
                    question: question.prompt,
                    topic: question.topic,
                  });
                })
              }
            >
              {tr("刷新 MSH 来源")}
            </button>
          )}
          {source?.kind === "MSH" ? (
            <p>
              MSH · {source.assignmentId} #{source.number}
            </p>
          ) : (
            <label>
              {tr("来源引用")}
              <input
                name="reference"
                required
                maxLength={120}
                defaultValue={
                  original?.source.kind === "manual"
                    ? original.source.reference
                    : ""
                }
                readOnly={!!previous}
              />
            </label>
          )}
          <label>
            {tr("反馈标题")}
            <input
              name="title"
              required
              maxLength={120}
              defaultValue={original?.title}
            />
          </label>
          <label>
            {tr("知识点")}
            <input
              key={imported?.topic}
              name="topic"
              required
              maxLength={120}
              defaultValue={imported?.topic || original?.topic}
              readOnly={!!imported?.topic}
            />
          </label>
          <fieldset className="learningRecipients">
            <legend>{tr("接收学生")}</legend>
            {data.students.map((student) => (
              <label className="check" key={student.id}>
                <input
                  name="studentId"
                  type="checkbox"
                  value={student.id}
                  defaultChecked={original?.studentIds.includes(student.id)}
                />
                {student.name}
              </label>
            ))}
          </fieldset>
          <label>
            {tr("原题")}
            <textarea
              key={imported?.question}
              name="original"
              required
              maxLength={1200}
              defaultValue={imported?.question ?? original?.original.question}
              readOnly={source?.kind === "MSH"}
            />
          </label>
          <label>
            {tr("原题参考数值")}
            <input
              name="originalAnswer"
              defaultValue={original?.original.answer}
              maxLength={27}
            />
          </label>
          <label>
            {tr("变式练习")}
            <textarea
              name="variant"
              required
              maxLength={1200}
              defaultValue={original?.variant.question}
            />
          </label>
          <label>
            {tr("变式参考数值")}
            <input
              name="variantAnswer"
              defaultValue={original?.variant.answer}
              maxLength={27}
            />
          </label>
          <p>{tr("答案留空时，学生提交后由教师核验。")}</p>
          <label>
            {tr("第一级提示")}
            <textarea
              name="hint1"
              required
              maxLength={1200}
              defaultValue={original?.hints[0]}
            />
          </label>
          <label>
            {tr("第二级提示")}
            <textarea
              name="hint2"
              required
              maxLength={1200}
              defaultValue={original?.hints[1]}
            />
          </label>
          {noteFields.map(([name, label]) => (
            <label key={name}>
              {tr(label)}
              <textarea
                name={name}
                required
                maxLength={1200}
                defaultValue={original?.[name]}
              />
            </label>
          ))}
          <label>
            {tr("下次反馈")}
            <input
              type="datetime-local"
              name="nextUpdate"
              required
              defaultValue={localTime(
                new Date(
                  original && Date.parse(original.nextUpdate) > Date.now()
                    ? original.nextUpdate
                    : Date.now() + 86400000,
                ),
              )}
            />
          </label>
          <footer>
            <button ref={previewButton} className="primary">
              {tr("预览三方内容")}
            </button>
          </footer>
        </fieldset>
        {(validation || preview.error || reloadSource.error) && (
          <p role="alert" tabIndex={-1} ref={alert}>
            {validation || preview.error || reloadSource.error}
          </p>
        )}
      </form>
      {confirm && (
        <section className="learningPreview" aria-label={tr("预览三方内容")}>
          <h3 ref={previewTitle} tabIndex={-1}>
            {confirm.draft.title} · v{confirm.view.version}
          </h3>
          <p>
            {tr("接收学生")} ·{" "}
            {confirm.view.recipients.map((student) => student.name).join("、")}
          </p>
          <p>
            {tr("当前已绑定家长")} · {confirm.view.teacher.parents}
          </p>
          <dl>
            <dt>{tr("教师内部记录")}</dt>
            <dd>{confirm.view.teacher.note}</dd>
            <dt>{tr("学生行动建议")}</dt>
            <dd>
              {confirm.view.student.note}
              <p>{confirm.view.student.question}</p>
            </dd>
            <dt>{tr("家庭支持建议")}</dt>
            <dd>
              {confirm.view.family.note}
              <p>
                {tr("下次反馈")} · {dateTime(confirm.view.family.nextUpdate)}
              </p>
            </dd>
          </dl>
          {previous && (
            <p>{tr("发布后，旧版将标记为已更新，保留原有学习证据。")}</p>
          )}
          <footer>
            <button
              disabled={busy}
              onClick={() => {
                setConfirm(undefined);
                requestAnimationFrame(() => previewButton.current?.focus());
              }}
            >
              {tr("返回编辑")}
            </button>
            <button
              className="primary"
              disabled={busy}
              onClick={() =>
                void publish.run(async () => {
                  await create(base + "/publish", {
                    draft: confirm.draft,
                    preview: confirm.view.preview,
                  });
                  saved();
                })
              }
            >
              {tr("确认发布")}
            </button>
          </footer>
          {publish.error && <p role="alert" tabIndex={-1} ref={publishAlert}>{publish.error}</p>}
        </section>
      )}
    </Modal>
  );
}
