import { useCallback, useEffect, useState } from "react";
import {
  ArrowUp,
  Check,
  ChevronRight,
  Link2,
  LogOut,
  Plus,
  RefreshCw,
  Send,
  UsersRound,
  BookOpenCheck,
} from "lucide-react";
import { z } from "zod";
import * as c from "../../../packages/contracts/src/learning";
import { tr, locale } from "./i18n";
import { key, request, mock } from "./api";
import { Load, useData, useWrite } from "./hooks";
import { Brand } from "./Campus";
import { Language } from "./Language";
import { Modal } from "./Editor";
import { Composer, Relationships, Provision } from "./Publish";
import { useCreation } from "./relay-data";
import "./learning.css";

type Role = "teacher" | "student" | "parent";
type Entry = c.Publication;
type Family = z.infer<typeof c.familyLink>;
type Detail = Extract<Entry, { role: "student" | "parent" }>;
type Context = {
  role: Role;
  base: string;
  childId?: string;
  refresh: () => void;
  review?: (topic: string) => void;
};
export function when(date: string) {
  return new Date(date).toLocaleString(locale(), {
    dateStyle: "medium",
    timeStyle: "short",
  });
}
const stages = {
  retry: "待重做",
  understand: "待理解",
  verify: "待验证",
  review: "待复习",
  verified: "本轮验证通过",
} as const;
const steps = {
  original: "独立重做",
  explain: "解释错因",
  variant: "变式练习",
  review: "间隔复习",
  done: "本轮验证通过",
} as const;
const kinds = {
  hint: "查看提示",
  attempt: "提交答案",
  schedule: "调整复习",
  assess: "教师核验",
  explain: "解释错因",
} as const;
const outcomes = {
  correct: "正确",
  incorrect: "再试一次",
  pending: "等待教师核验",
  recorded: "已记录",
} as const;

export default function Learning({
  role,
  user,
  reset,
  revision = 0,
  review,
}: {
  role: Role;
  user: string;
  reset: () => void;
  revision?: number;
  review?: Context["review"];
}) {
  const [version, reload] = useState(0),
    [choice, select] = useState(""),
    [provision, show] = useState(false);
  const refresh = useCallback(() => reload((v) => v + 1), []);
  const { data, error } = useData("learning-" + role, version + revision, (s) =>
    request("/learning/workspace", c.workspace, undefined, "GET", s),
  );
  const family = role === "parent";
  const exit = useWrite(reset);
  useEffect(() => {
    if (!family) return;
    const sync = () => {
      if (!document.hidden) refresh();
    };
    window.addEventListener("expired", reset);
    window.addEventListener("focus", sync);
    document.addEventListener("visibilitychange", sync);
    const timer = window.setInterval(sync, 30000);
    return () => {
      window.removeEventListener("expired", reset);
      window.removeEventListener("focus", sync);
      document.removeEventListener("visibilitychange", sync);
      clearInterval(timer);
    };
  }, [family, refresh, reset]);
  const pick = family
    ? data?.links.map((l) => ({
        id: l.id,
        name: l.studentName + " · " + l.className,
        unread: undefined,
      }))
    : data?.classes;
  const selected =
    pick?.find((x) => x.id === choice) ??
    pick?.find((x) => x.unread) ??
    pick?.[0];
  const selectedId = selected?.id;
  useEffect(() => {
    if (selectedId) select(selectedId);
  }, [selectedId]);
  const link = data?.links.find((x) => x.id === selected?.id);
  const classId = family ? link?.classId : selected?.id;
  const body = (
    <div className="learning">
      <Load error={error} retry={refresh}>
        {data ? (
          <>
            <div className="learnHead">
              {family ? (
                <h1>{tr("孩子看板")}</h1>
              ) : (
                role === "student" && <h2>{tr("今日学习")}</h2>
              )}
              {!!pick?.length && (
                <select
                  aria-label={tr(family ? "切换孩子" : "选择班级")}
                  value={selected?.id}
                  onChange={(e) => select(e.target.value)}
                >
                  {pick.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                      {!!x.unread &&
                        " · " +
                          tr("{n} 条未读").replace("{n}", String(x.unread))}
                    </option>
                  ))}
                </select>
              )}
              <button aria-label={tr("刷新")} onClick={refresh}>
                <RefreshCw />
              </button>
              {data.canProvision && (
                <button onClick={() => show(true)}>
                  <Plus />
                  {tr("添加校园账号")}
                </button>
              )}
            </div>
            {family && <Binding {...{ link, refresh }} />}
            {provision && (
              <Provision close={() => show(false)} refresh={refresh} />
            )}
            {classId ? (
              <Board
                key={selected?.id}
                {...{ role, refresh, review }}
                version={version + revision}
                childId={link?.studentId}
                base={"/classes/" + key(classId) + "/learning"}
              />
            ) : (
              !family && (
                <div className="learnEmpty">
                  <BookOpenCheck />
                  <h2>{tr("暂无可用班级")}</h2>
                  <p>
                    {tr(
                      role === "teacher"
                        ? "请先在班务与交棒中创建班级，添加学生。"
                        : "请联系老师加入班级。",
                    )}
                  </p>
                </div>
              )
            )}
          </>
        ) : undefined}
      </Load>
    </div>
  );
  if (!family) return body;
  return (
    <main className="familyShell">
      <div className="familyBar">
        <Brand />
        <span>{user}</span>
        <Language />
        <button
          aria-label={tr("退出登录")}
          onClick={() =>
            void exit.run(async () => {
              await request("/auth/logout", z.object({}), {});
            })
          }
        >
          <LogOut />
        </button>
      </div>
      {exit.error && <p role="alert">{exit.error}</p>}
      {body}
    </main>
  );
}

function Binding({ link, refresh }: { link?: Family; refresh: () => void }) {
  const action = useWrite(refresh),
    [confirming, confirm] = useState(false),
    [code, edit] = useState("");
  return (
    <details
      className="binding"
      open={!link || undefined}
      key={link?.id ?? "none"}
    >
      <summary>
        <Link2 />
        {tr(link ? "管理绑定" : "绑定孩子")}
      </summary>
      <form
        className="learnLine"
        onSubmit={(e) => {
          e.preventDefault();
          void action.run(async () => {
            await request("/learning/accept", c.actionResult, {
              code: code.trim(),
            });
            edit("");
          });
        }}
      >
        <label>
          {tr("教师核验后提供的一次性邀请码")}
          <input
            autoComplete="off"
            value={code}
            onChange={(e) => edit(e.target.value)}
            required
            maxLength={32}
          />
        </label>
        <button className="primary" disabled={action.busy}>
          {tr("确认绑定")}
        </button>
        {link && (
          <button type="button" onClick={() => confirm(true)}>
            {tr("解除绑定")}
          </button>
        )}
      </form>
      {confirming && link && (
		<Modal title={tr("解除绑定")} close={() => { if (!action.busy) confirm(false); }}>
          <p>
            {link.studentName} · {link.className}
          </p>
          <button
            className="primary"
            disabled={action.busy}
            onClick={() =>
              void action.run(async () => {
                await request(
                  "/learning/links/" + key(link.id) + "/revoke",
                  c.actionResult,
                  { expected_revision: link.revision },
                );
                confirm(false);
              })
            }
          >
            {tr("确认解除")}
          </button>
          {action.error && <p role="alert">{action.error}</p>}
        </Modal>
      )}
      {!confirming && action.error && <p role="alert">{action.error}</p>}
    </details>
  );
}

function Board(ctx: Context & { version: number }) {
  const { role, base, childId, version, refresh } = ctx;
  const [mode, set] = useState<
    "new" | "links" | Extract<Entry, { role: "teacher" }> | null
  >(null);
  const [pages, move] = useState<string[]>([]),
    cursor = pages.at(-1);
  const q = new URLSearchParams();
  if (cursor) q.set("cursor", cursor);
  if (childId) q.set("childId", childId);
  const result = useData(base + "?" + q, version, (s) =>
    request(base + "?" + q, c.feed, undefined, "GET", s),
  );
  const data = result.data,
    teacher = role === "teacher";
  const [message, tell] = useState("");
  function saved() {
    set(null);
    move([]);
    tell(tr("反馈已发布"));
    refresh();
  }
  if (!data)
    return (
      <Load
        error={result.error}
        retry={() => {
          move([]);
          refresh();
        }}
      />
    );
  const active = data.items.filter((x) => x.state === "published");
  return (
    <>
      {teacher && !mock && (
        <div className="learnToolbar">
          <button onClick={() => set("links")}>
            <UsersRound />
            {tr("家长绑定")}
          </button>
          <button
            className="primary"
            disabled={!data.students.length}
            onClick={() => {
              tell("");
              set("new");
            }}
          >
            <Send />
            {tr("发布反馈")}
          </button>
        </div>
      )}
      {message && <p role="status">{message}</p>}
      {mode === "links" ? (
        <Relationships {...{ data, base, refresh }} close={() => set(null)} />
      ) : (
        mode && (
          <Composer
            {...{ data, base, saved }}
            close={() => set(null)}
            previous={mode === "new" ? undefined : mode}
          />
        )
      )}
      {!!active.length && (
        <div className="learnSection">
          <h2>
            {tr(
              teacher
                ? "发布记录"
                : role === "student"
                  ? "学习事项"
                  : "教师通知",
            )}
          </h2>
          <span>
            {tr("最近更新")} · {when(active[0].issuedAt)}
          </span>
        </div>
      )}
      {!data.items.length && (
        <div className="learnEmpty">
          <BookOpenCheck />
          <h2>{tr("暂无学习反馈")}</h2>
          <p>
            {tr(
              mock
                ? "本地演示只读。请连接学校后发布反馈。"
                : teacher && !data.students.length
                  ? "请先在班务与交棒中创建班级，添加学生。"
                  : teacher
                    ? "选择学生，录入一道错题，再预览三方内容。"
                    : "老师发布后，学习事项将显示在这里。",
            )}
          </p>
        </div>
      )}
      {data.items.map((v) => (
        <article className="learnRow" key={v.id}>
          <div className="learnTitle">
            <span>{v.topic}</span>
            <h3>{v.title}</h3>
            <strong>
              {v.state === "superseded"
                ? tr("已更新")
                : v.role === "teacher"
                  ? tr("已发布")
                  : v.role !== "expired" && tr(stages[v.progress.stage])}
            </strong>
          </div>
          {v.role === "teacher" ? (
            <TeacherItem
              v={v}
              ctx={ctx}
              revise={() => {
                tell("");
                set(v);
              }}
            />
          ) : (
            v.role !== "expired" && <LearningItem ctx={ctx} v={v} />
          )}
          <Proof proof={v.proof} />
        </article>
      ))}
      <div className="learnPager">
        {pages.length > 0 && (
          <button onClick={() => move((p) => p.slice(0, -1))}>
            {tr("上一页")}
          </button>
        )}
        {data.next_cursor && (
          <button onClick={() => move([...pages, data.next_cursor!])}>
            {tr("下一页")}
            <ChevronRight />
          </button>
        )}
      </div>
      {!teacher && (
        <Questions
          {...ctx}
          snapshot={JSON.stringify(
            active.map((item) => [
              item.id,
              item.proof.version,
              item.role === "parent" || item.role === "student"
                ? item.progress.revision
                : null,
            ]),
          )}
        />
      )}
    </>
  );
}

function Proof({ proof: p }: { proof: z.infer<typeof c.proof> }) {
  return (
    <details className="learnProof">
      <summary>
        {tr("事实来源")} · {p.kind === "manual" ? tr("教师录入") : "MSH"} · v
        {p.version}
      </summary>
      <dl>
        <dt>{tr("依据")}</dt>
        <dd>{p.reference}</dd>
        <dt>{tr("记录时间")}</dt>
        <dd>{when(p.at)}</dd>
        <dt>{tr("可见范围")}</dt>
        <dd>
          {tr(
            p.scope === "class"
              ? "本班教师"
              : p.scope === "family"
                ? "已绑定家长"
                : "仅本人",
          )}
        </dd>
        <dt>{tr("核验方式")}</dt>
        <dd>
          {tr(
            p.method === "teacher_selection"
              ? "教师确认题目与接收人"
              : "MSH 复核题目，教师指定接收人",
          )}
        </dd>
        <dt>{tr("来源版本")}</dt>
        <dd>
          <code>{p.revision}</code>
        </dd>
        {p.dependency && (
          <>
            <dt>{tr("上一版记录")}</dt>
            <dd>{p.dependency}</dd>
          </>
        )}
      </dl>
    </details>
  );
}

function TeacherItem({
  v,
  ctx,
  revise,
}: {
  v: Extract<Entry, { role: "teacher" }>;
  ctx: Context;
  revise: () => void;
}) {
  const action = useWrite(ctx.refresh),
    create = useCreation();
  return (
    <>
      <p>{v.draft.teacherNote}</p>
      <dl className="learnCounts">
        {(
          [
            [v.recipients.length, "接收学生"],
            [v.read, "学生已读"],
            [v.pending, "待教师核验"],
            [v.verified, "本轮通过"],
          ] as const
        ).map(([n, l]) => (
          <div key={l}>
            <dt>{tr(l)}</dt>
            <dd>{n}</dd>
          </div>
        ))}
      </dl>
      <p className="learnMeta">
        {tr("下次反馈")} · {when(v.nextUpdate)}
      </p>
      <details>
        <summary>{tr("查看学习证据")}</summary>
        {v.recipients.map((s) => (
          <section className="learnPerson" key={s.id}>
			<h4 id={"learning-step-" + s.id} tabIndex={-1}>
              {s.name} · {tr(stages[s.stage])}
            </h4>
            <Trail entries={s.entries} />
            {s.pending && v.state === "published" && (
              <form
                className="learnLine"
                onKeyDown={(e) => {
                  if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") e.preventDefault();
                }}
                onSubmit={(e) => {
                  e.preventDefault();
                  if (action.busy) return;
                  const fields = new FormData(
                    e.currentTarget,
                    (e.nativeEvent as SubmitEvent).submitter,
                  );
                  const correct = fields.get("result") === "yes";
                  void action.run(async () => {
                    await create(ctx.base + "/" + key(v.id) + "/actions", {
                      expected_revision: s.revision,
                      action: {
                        kind: "assess",
                        studentId: s.id,
                        correct,
                        reason: String(fields.get("reason")),
                      },
                    });
                    document.getElementById("learning-step-" + s.id)?.focus();
                  });
                }}
              >
                <p>
                  {
                    v.draft[s.step === "variant" ? "variant" : "original"]
                      .question
                  }
                </p>
                <label>
                  {tr("核验意见")}
                  <input name="reason" required maxLength={1200} />
                </label>
                <button
                  className="primary"
                  name="result"
                  value="yes"
                  aria-disabled={action.busy}
                >
                  {tr("核验正确")}
                </button>
                <button name="result" value="no" aria-disabled={action.busy}>
                  {tr("请再试一次")}
                </button>
              </form>
            )}
          </section>
        ))}
      </details>
      {v.state === "published" && (
        <button onClick={revise}>{tr("更正反馈")}</button>
      )}
      {action.error && <p role="alert">{action.error}</p>}
    </>
  );
}
function Trail({ entries }: { entries: c.Progress["entries"] }) {
  return entries.length ? (
    <ol className="learnTrail">
      {entries.map((e, i) => (
        <li key={i}>
          <time>{when(e.at)}</time>
          <b>
            {tr(steps[e.step])} · {tr(kinds[e.kind])}
          </b>{" "}
          · {tr(outcomes[e.outcome])}
          {e.text && <p>{e.kind === "schedule" ? when(e.text) : e.text}</p>}
        </li>
      ))}
    </ol>
  ) : (
    <p>{tr("暂无学习证据")}</p>
  );
}
function LearningItem({ v, ctx }: { v: Detail; ctx: Context }) {
  const p = v.progress,
    action = useWrite(ctx.refresh),
    create = useCreation();
  const [answer, edit] = useState(""),
    [days, plan] = useState(1);
  const path = ctx.base + "/" + key(v.id);
  function apply(command: c.LearningAction) {
    if (action.busy) return;
    void action.run(async () => {
      await create(path + "/actions", {
        action: command,
        expected_revision: p.revision,
      });
      edit("");
    });
  }
  const locked =
    p.step === "review" && !!p.due && new Date(p.due).getTime() > Date.now();
  const explaining = p.step === "explain";
  const last = v.role === "student" ? v.progress.entries.at(-1) : undefined;
  return (
    <>
      <p className="learnMeta">
        {tr("更新于")} {when(p.updatedAt)} · {tr("下次反馈")}{" "}
        {when(v.nextUpdate)}
      </p>
      <p>{v.note}</p>
      {v.role === "parent" ? (
        <ul className="familyProgress">
          <li>
            {tr(v.progress.completedOriginal ? "已独立重做" : "原题尚待核验")}
          </li>
          <li>
            {tr("下一步")} ·{" "}
            {p.pending ? tr("等待教师核验") : tr(steps[p.step])}
          </li>
          {v.progress.verifiedAt && (
            <li>
              {tr("本轮验证通过")} · {when(v.progress.verifiedAt)}
            </li>
          )}
        </ul>
      ) : (
        <>
          {p.step !== "done" && (
            <div className="exercise">
              <h4>{tr(steps[p.step])}</h4>
              <p className="problemLine">{v.question}</p>
              {v.hints.map((hint, i) => (
                <p className="hintLine" key={i}>
                  {tr("提示")} {i + 1} · {hint}
                </p>
              ))}
              {last?.outcome === "incorrect" && (
                <p role="status">{tr("再试一次")}</p>
              )}
              {p.pending ? (
                <p role="status">{tr("等待教师核验")}</p>
              ) : (
                !locked && (
                  <form
                    className="learnLine"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!action.busy && answer.trim())
                        apply(
                          explaining
                            ? { kind: "explain", reason: answer }
                            : { kind: "attempt", answer },
                        );
                    }}
                  >
                    <label>
                      {tr(
                        explaining
                          ? "上次哪里出错了？这次怎么判断？"
                          : "我的答案",
                      )}
                      <textarea
                        required
                        maxLength={1200}
                        value={answer}
                        onChange={(e) => edit(e.target.value)}
                        rows={2}
                      />
                    </label>
                    <button
                      className="primary"
                      aria-disabled={action.busy || !answer.trim()}
                    >
                      {tr(explaining ? "记录思路" : "提交答案")}
                    </button>
                    {v.hints.length < 2 && (
                      <button
                        type="button"
                        aria-disabled={action.busy}
                        onClick={() => apply({ kind: "hint" })}
                      >
                        {tr(v.hints.length ? "再提示一步" : "给我提示")}
                      </button>
                    )}
                  </form>
                )
              )}
            </div>
          )}
          <details>
            <summary>{tr("我的学习证据")}</summary>
            <Trail entries={v.progress.entries} />
          </details>
          {ctx.review && (
            <button onClick={() => ctx.review?.(v.topic)}>
              {tr("AI 复习")}
            </button>
          )}
        </>
      )}
      {p.due && (
        <p>
          {tr("复习时间")} · {when(p.due)}
        </p>
      )}
      {v.role === "student" && p.due && !p.pending && (
        <div className="learnLine">
          <label>
            {tr("从今天起")}
            <select value={days} onChange={(e) => plan(Number(e.target.value))}>
              {[1, 2, 3, 5, 7, 14].map((n) => (
                <option key={n} value={n}>
                  {tr("{n} 天后").replace("{n}", String(n))}
                </option>
              ))}
            </select>
          </label>
          <button
            onClick={() => apply({ kind: "schedule", days })}
            aria-disabled={action.busy}
          >
            {tr("调整复习")}
          </button>
        </div>
      )}
      {!p.read && (
        <button
          aria-disabled={action.busy}
          onClick={() => {
            if (action.busy) return;
            void action.run(async () => {
              await request(path + "/read", z.object({ id: z.string() }), {
                childId: ctx.childId,
              });
            });
          }}
        >
          <Check />
          {tr("标为已读")}
        </button>
      )}
      {action.error && <p role="alert">{action.error}</p>}
    </>
  );
}

function Questions({
  base,
  childId,
  role,
  snapshot,
}: Context & { snapshot: string }) {
  const [q, setQ] = useState(""),
    [answer, show] = useState<{
      q: string;
      snapshot: string;
      data: z.infer<typeof c.reply>;
    }>();
  const action = useWrite(() => {});
  const suggestions =
    role === "parent"
      ? ([
          "最近要关注什么？",
          "哪些已重做完成？",
          "如何在家帮助复习？",
        ] as const)
      : (["今天的下一步是什么？", "哪些已重做完成？", "我的复习计划"] as const);
  function send(question: string) {
    if (!question.trim()) return;
    show(undefined);
    void action.run(async () => {
      const data = await request(base + "/ask", c.reply, { childId, question });
      show({ q: question, data, snapshot });
      setQ("");
    });
  }
  return (
    <section className="learnConversation">
      <div aria-live="polite">
        {answer?.snapshot === snapshot && (
          <>
            <p className="learnQuestion">{answer.q}</p>
            {answer.data.items.length ? (
              answer.data.items.map((v) => (
                <div key={v.id} className="learnReply">
                  <strong>
                    {v.title} · {tr(stages[v.stage])}
                  </strong>
                  <p>
                    {tr(steps[v.step])}
                    {v.due && " · " + when(v.due)}
                  </p>
                  <p>{v.note}</p>
                  <Proof proof={v.proof} />
                </div>
              ))
            ) : (
              <p>{tr("当前记录不足以回答这个问题。")}</p>
            )}
            {answer.data.more && <p>{tr("仅根据最近 12 条记录回答。")}</p>}
          </>
        )}
      </div>
      <div className="learnSuggestions">
        {suggestions.map((q) => (
          <button disabled={action.busy} key={q} onClick={() => send(tr(q))}>
            {tr(q)}
          </button>
        ))}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          send(q);
        }}
      >
        <input
          maxLength={300}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label={tr("询问学习记录")}
          placeholder={tr("询问学习记录")}
        />
        <button
          className="primary"
          disabled={action.busy || !q.trim()}
          aria-label={tr("发送问题")}
        >
          <ArrowUp />
        </button>
      </form>
      {action.error && <p role="alert">{action.error}</p>}
    </section>
  );
}
