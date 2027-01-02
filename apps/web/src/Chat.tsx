import { tr } from "./i18n";
import { lazy, Suspense, Fragment, type ReactNode } from "react";
import type { Task } from "./protocol";
import { mock } from "./api";
import {
  Copy,
  Check,
  RotateCw,
  Pencil,
  Square,
  BookOpen,
  Table2,
  ListChecks,
} from "lucide-react";
const Reply = lazy(() => import("./Reply"));
import { useState, useRef, useEffect } from "react";
import { Dictate, ReadAloud } from "./Voice";
import { ArrowUp, Plus, X, FileText } from "lucide-react";
import { z } from "zod";
import { clientId, GatewayError, request, key, list } from "./api";
import { session, message, model, id, status } from "./protocol";
import { Load, useData, useWrite } from "./hooks";
import type { Live } from "./Space";
import { QuickSetup } from "./Providers";
export type Draft = {
  text: string;
  files: { id: string; name: string }[];
  effort: string;
};
export function Mark() {
  return (
    <svg className="mark" viewBox="0 0 60 54" aria-hidden="true">
      {Array.from({ length: 9 }, (_, i) =>
        Array.from({ length: 7 }, (_, j) => {
          const d = Math.abs(i - 4);
          return (
            <circle
              key={i + "-" + j}
              cx={6 + i * 6}
              cy={5 + j * 6 + (4 - d) * 1.9}
              r={i === 4 ? 1.35 : 2.46 - j * 0.1}
              fill="currentColor"
              opacity={1 - j * 0.065}
            />
          );
        }),
      )}
    </svg>
  );
}
export function Chat({
  student,
  tasks,
  panel,
  links,
  campus,
  guide,
  plugins,
  drafts,
  source,
  modelId,
  choose,
  sid,
  version,
  refresh,
  track,
  open,
  seed,
  learningReview,
}: {
  student: boolean;
  tasks: Task[];
  panel: (t: Task) => ReactNode;
  links: { id: string; status: string }[];
  campus: () => void;
  guide: () => void;
  plugins: { name: string; prompt: string; enabled: boolean }[];
  drafts: Map<string, Draft>;
  source?: { id: string; name: string; back: () => void };
  modelId: string;
  choose: (value: string) => void;
  sid?: string;
  open: (s: string) => void;
  seed: string;
  learningReview?: boolean;
} & Live) {
  const { data, error } = useData("chat" + sid, version, async (signal) => {
    const [messages, models] = await Promise.all([
      sid ? list("/sessions/" + key(sid) + "/messages", message, signal) : [],
      list("/models", model, signal),
    ]);
    return { messages, models: models.filter((m) => m.configured) };
  });
  const draftKey = sid
    ? "session:" + sid
    : source
      ? "space:" + source.id
      : learningReview ? "learning-review" : "new";
  const draft = drafts.get(draftKey);
  const [text, type] = useState(draft?.text ?? seed),
    [effort, level] = useState(draft?.effort ?? ""),
    [setup, configure] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const current = data?.models.find((m) => m.id === modelId) ?? data?.models[0];
  const write = useWrite(refresh);
  const bottom = useRef<HTMLDivElement>(null);
  const count = data?.messages.length;
  useEffect(() => {
    if (count) bottom.current?.scrollIntoView({ block: "nearest" });
  }, [count]);
  const [files, setFiles] = useState<Draft["files"]>(draft?.files ?? []);
  useEffect(() => {
    if (text || files.length) drafts.set(draftKey, { text, files, effort });
    else drafts.delete(draftKey);
  }, [draftKey, drafts, text, files, effort]);
  const picker = useRef<HTMLInputElement>(null);
  function upload(list: FileList | null) {
    const selected = Array.from(list ?? []);
    if (!selected.length) return;
    void write.run(async () => {
      if (
        files.length + selected.length > 5 ||
        selected.some(
          (f) =>
            f.size > 2097152 ||
            !["image/jpeg", "image/png", "application/pdf"].includes(f.type),
        )
      )
        throw new GatewayError(
          422,
          tr("最多 5 个 JPG、PNG 或 PDF 文件，每个不超过 2 MB。"),
        );
      for (const f of selected) {
        const body = new FormData();
        body.append("file", f);
        const res = await fetch("/api/v1/files", {
          method: "POST",
          headers: { "X-Requested-With": "CampusTalk" },
          body,
          credentials: "same-origin",
          redirect: "error",
        });
        if (!res.ok)
          throw new GatewayError(res.status, tr("上传失败，请重新选择文件。"));
        const file = z
          .object({ data: z.object({ id }) })
          .parse(await res.json());
        setFiles((prev) => [...prev, { id: file.data.id, name: f.name }]);
      }
    });
  }
  const previous = useRef({ payload: "", id: "", session: sid });
  const [copied, copy] = useState("");
  const running = tasks.find((t) =>
    ["running", "queued", "cancelling"].includes(t.status),
  );
  const ready = (id: string) =>
    !student &&
    current?.capabilities?.toolCalling !== false &&
    links.some((l) => l.id === id && l.status === "configured");
  const suggestions = source
    ? [
        [tr("核对记录"), tr("哪些记录还待确认？")],
        [tr("整理变化"), tr("根据已确认记录分析变化")],
        [tr("制定计划"), tr("根据已确认记录拟一份复习计划")],
      ]
    : [
        ready("MSH")
          ? [
              tr("分析数学作业"),
              tr("分析最近三周的数学作业，找出需要重练的知识点"),
            ]
          : [tr("制定复习计划"), tr("帮我安排一周的复习计划，科目是")],
        current?.capabilities?.toolCalling === false
          ? [tr("讲解难题"), tr("请分步骤讲解这道题：")]
          : [
              student ? tr("整理错题") : tr("记录成绩"),
              student
                ? tr("帮我建一张错题表，记录")
                : tr("帮我建一张成绩表，记录"),
            ],
        ready("MC")
          ? [tr("查看班级德育"), tr("查看授权班级的德育概况")]
          : [
              student ? tr("梳理知识点") : tr("准备讲评课"),
              student
                ? tr("帮我梳理以下知识点：")
                : tr("帮我为以下错题设计一节讲评课："),
            ],
      ];
  function send(value = text) {
    if (!current || running || !value.trim() || write.busy) return;
    const body = {
      content: value,
      ...(source ? { space_id: source.id } : {}),
      attachments: files.map((x) => x.id),
      model_id: current.id,
      reasoning_effort: current.reasoning_efforts.includes(effort)
        ? effort
        : null,
    };
    const payload = JSON.stringify(body);
    const last = previous.current;
    if (last.payload !== payload) {
      last.payload = payload;
      last.id = clientId();
    }
    void write.run(async () => {
      last.session ??= (
        await request("/sessions", session, {
          title: value.trim().slice(0, 35),
        })
      ).id;
      const result = await request(
        "/sessions/" + key(last.session) + "/messages",
        z.object({ message_id: id, task_id: id, status }),
        { ...body, client_message_id: last.id },
      );
      last.payload = "";
      drafts.delete(draftKey);
      setFiles([]);
      type("");
      open(last.session);
      track(result.task_id);
    });
  }
  return (
    <Load error={error} retry={refresh}>
      {data && (
        <>
          <div className="messages">
            {!data.messages.length && (
              <section className="welcome">
                <Mark />
                <h1>
                  {student ? tr("今天想学什么？") : tr("今天想完成什么？")}
                </h1>
                {current ? (
                  <div className="suggestions">
                    {suggestions.map(([title, prompt], index) => {
                      const Icon = [BookOpen, Table2, ListChecks][index];
                      return (
                        <button
                          key={title}
                          onClick={() => {
                            type(
                              (old) =>
                                old +
                                (old && old !== seed ? "\n" : "") +
                                prompt,
                            );
                            input.current?.focus();
                          }}
                        >
                          <Icon />
                          {title}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <>
                    <button className="connect" onClick={() => configure(true)}>
                      {tr("连接 AI 助手")}
                    </button>
                    <button className="linkSchool" onClick={guide}>
                      {tr("新手引导")}
                    </button>
                  </>
                )}
                {!student && !ready("MSH") && !source && (
                  <button className="linkSchool" onClick={campus}>
                    {tr("接入校园服务")}
                  </button>
                )}
              </section>
            )}
            {data.messages.map((m, i) => (
              <Fragment key={m.id}>
                <div key={m.id} className={m.role}>
                  {m.role === "assistant" && <Mark />}
                  {m.role === "user" ? (
                    <p>{m.content}</p>
                  ) : /<[｜|]{2}DSML[｜|]{2}/i.test(m.content) ? (
                    <p>{tr("模型返回的工具指令未执行，请核对任务结果。")}</p>
                  ) : (
                    <Suspense fallback={<p>{m.content}</p>}>
                      <Reply content={m.content} />
                    </Suspense>
                  )}
                  <div className="messageTools">
                    <button
                      aria-label={tr("复制")}
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(m.content);
                          copy(m.id);
                        } catch {
                          copy("error");
                        }
                      }}
                    >
                      {copied === m.id ? <Check /> : <Copy />}
                    </button>
                    {copied === "error" && (
                      <span role="alert">{tr("请手动复制")}</span>
                    )}
                    {m.role === "user" ? (
                      <button
                        aria-label={tr("编辑重发")}
                        onClick={() => {
                          type(m.content);
                          input.current?.focus();
                        }}
                      >
                        <Pencil />
                      </button>
                    ) : (
                      data.messages[i - 1]?.role === "user" &&
                      !files.length &&
                      !text && (
                        <button
                          aria-label={tr("重新生成")}
                          disabled={!!running}
                          onClick={() => send(data.messages[i - 1].content)}
                        >
                          <RotateCw />
                        </button>
                      )
                    )}
                    {m.role === "assistant" && (
                      <ReadAloud
                        text={
                          /<[｜|]{2}DSML[｜|]{2}/i.test(m.content)
                            ? tr("模型返回的工具指令未执行，请核对任务结果。")
                            : m.content
                        }
                      />
                    )}
                  </div>
                </div>
                {m.role === "user" &&
                  tasks.filter((t) => t.id === m.task_id).map(panel)}
              </Fragment>
            ))}
          </div>
          <form
            className="composer"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              upload(e.dataTransfer.files);
            }}
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
          >
            {source && (
              <button
                type="button"
                className="contextLink"
                onClick={source.back}
              >
                {tr("返回空间 ·")} {source.name}
              </button>
            )}
            {write.busy && <p role="status">{tr("正在提交…")}</p>}
            {write.error && <p role="alert">{write.error}</p>}
            <input
              ref={picker}
              type="file"
              hidden
              multiple
              accept=".png,.jpg,.jpeg,.pdf"
              onChange={(e) => {
                upload(e.target.files);
                e.target.value = "";
              }}
            />
            {files.map((f) => (
              <button
                type="button"
                disabled={write.busy}
                className="fileChip"
                key={f.id}
                onClick={() => setFiles(files.filter((x) => x.id !== f.id))}
              >
                <FileText size={16} />
                {f.name}
                <X size={14} />
              </button>
            ))}
            {plugins.some((p) => p.enabled) && (
              <div className="shortcuts">
                {plugins
                  .filter((p) => p.enabled)
                  .map((p) => (
                    <button
                      key={p.name}
                      type="button"
                      onClick={() => {
                        type((old) => old + (old ? "\n" : "") + p.prompt);
                        input.current?.focus();
                      }}
                    >
                      {p.name}
                    </button>
                  ))}
              </div>
            )}
            <textarea
              aria-label={tr("消息")}
              rows={1}
              onPaste={(e) => {
                if (e.clipboardData.files.length) {
                  e.preventDefault();
                  upload(e.clipboardData.files);
                }
              }}
              ref={input}
              disabled={write.busy}
              placeholder={
                current
                  ? tr("给校语发消息")
                  : tr("写下你的问题，连接助手后发送")
              }
              value={text}
              onChange={(e) => type(e.target.value)}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing
                ) {
                  e.preventDefault();
                  send();
                }
              }}
            />
            <footer>
              <button
                type="button"
                title={tr("添加作业附件")}
                aria-label={tr("上传附件")}
                disabled={write.busy}
                onClick={() => picker.current?.click()}
              >
                <Plus />
              </button>
              <Dictate
                key={sid}
                append={(value) => type((old) => old + value)}
                disabled={write.busy}
              />
              {!current && data.messages.length > 0 && (
                <button
                  type="button"
                  className="setup"
                  onClick={() => configure(true)}
                >
                  {tr("连接 AI 助手")}
                </button>
              )}
              {current && !mock && (
                <span className="live">{tr("在线模型")}</span>
              )}
              {current && (
                <select
                  aria-label={tr("模型")}
                  value={current?.id ?? ""}
                  onChange={(e) => {
                    choose(e.target.value);
                    level("");
                  }}
                >
                  {!current && <option>{tr("暂无可用模型")}</option>}
                  {data.models.map((m) => (
                    <option value={m.id} key={m.id}>
                      {m.id === "school-default" ? tr("学校助手") : m.name}
                    </option>
                  ))}
                </select>
              )}
              {!!current?.reasoning_efforts.length && (
                <select
                  aria-label={tr("推理强度")}
                  value={effort}
                  onChange={(e) => level(e.target.value)}
                >
                  <option value="">{tr("默认强度")}</option>
                  {current.reasoning_efforts.map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              )}
              {running ? (
                <button
                  aria-label={tr("停止生成")}
                  type="button"
                  disabled={running.status === "cancelling" || write.busy}
                  onClick={() =>
                    write.run(async () => {
                      await request(
                        "/tasks/" + key(running.id) + "/cancel",
                        z.object({}),
                        {},
                      );
                    })
                  }
                >
                  <Square />
                </button>
              ) : (
                <button
                  aria-label={tr("发送")}
                  className="primary"
                  disabled={write.busy || !text.trim() || !current}
                >
                  <ArrowUp />
                </button>
              )}
            </footer>
          </form>
          {setup && (
            <div className="providerList quickSetup">
              <QuickSetup
                close={() => {
                  configure(false);
                  requestAnimationFrame(() => input.current?.focus());
                }}
                refresh={refresh}
              />
            </div>
          )}
          <div ref={bottom} />
        </>
      )}
    </Load>
  );
}
