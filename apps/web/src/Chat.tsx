import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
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
const grading = "请批改附件中的作业。班级 ID：　作业 ID：　学生 ID：";
export function Chat({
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
}: {
  drafts: Map<string, Draft>;
  source?: { id: string; name: string; back: () => void };
  modelId: string;
  choose: (value: string) => void;
  sid?: string;
  open: (s: string) => void;
  seed: string;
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
      : "new";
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
          "最多 5 个 JPG、PNG 或 PDF 文件，每个不超过 2 MB。",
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
          throw new GatewayError(res.status, "上传失败，请重新选择文件。");
        const file = z
          .object({ data: z.object({ id }) })
          .parse(await res.json());
        setFiles((prev) => [...prev, { id: file.data.id, name: f.name }]);
      }
    });
  }
  const previous = useRef({ payload: "", id: "", session: sid });
  function send() {
    if (!current || !text.trim() || write.busy) return;
    const body = {
      content: source ? text + "\n（信息空间 ID：" + source.id + "）" : text,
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
        await request("/sessions", session, { title: text.trim().slice(0, 35) })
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
                <span className="orb" />
                <h1>今天想完成什么？</h1>
                <div>
                  {["分析最近一次作业", "批改学生作业", "查看班级德育概况"].map(
                    (x) => (
                      <button
                        type="button"
                        key={x}
                        onClick={() => {
                          const prompt = x === "批改学生作业" ? grading : x;
                          type((old) =>
                            old.includes(prompt)
                              ? old
                              : old +
                                (old && old !== seed ? "\n" : "") +
                                prompt,
                          );
                          input.current?.focus();
                          if (x === "批改学生作业") picker.current?.click();
                        }}
                      >
                        {x}
                      </button>
                    ),
                  )}
                </div>
              </section>
            )}
            {data.messages.map((m) => (
              <div key={m.id} className={m.role}>
                <strong>{m.role === "user" ? "我" : "CampusTalk"}</strong>
                {m.role === "user" ? (
                  <p>{m.content}</p>
                ) : /<[｜|]{2}DSML[｜|]{2}/i.test(m.content) ? (
                  <p>模型返回的工具指令未执行，请核对任务结果。</p>
                ) : (
                  <Markdown
                    skipHtml
                    remarkPlugins={[remarkGfm]}
                    allowedElements={[
                      "p",
                      "strong",
                      "em",
                      "del",
                      "ul",
                      "ol",
                      "li",
                      "blockquote",
                      "code",
                      "pre",
                      "h2",
                      "h3",
                      "h4",
                      "table",
                      "thead",
                      "tr",
                      "th",
                      "tbody",
                      "td",
                      "br",
                    ]}
                    unwrapDisallowed
                    components={{
                      table: ({ children }) => (
                        <div className="scroll">
                          <table>{children}</table>
                        </div>
                      ),
                    }}
                  >
                    {m.content}
                  </Markdown>
                )}
                {m.role === "assistant" && (
                  <ReadAloud
                    text={
                      /<[｜|]{2}DSML[｜|]{2}/i.test(m.content)
                        ? "模型返回的工具指令未执行，请核对任务结果。"
                        : m.content
                    }
                  />
                )}
              </div>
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
                返回空间 · {source.name}
              </button>
            )}
            {!current && (
              <small className="draftHint">
                可先编辑草稿，添加模型后即可发送。选择附件会立即上传。
              </small>
            )}
            {text.includes("批改附件") && (
              <small className="draftHint">
                请从校方作业系统的班级、作业详情和学生名册核对相应
                ID。找不到时请联系学校管理员。
              </small>
            )}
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
            <textarea
              aria-label="消息"
              ref={input}
              disabled={write.busy}
              placeholder={
                current
                  ? "输入消息，Shift + Enter 换行"
                  : "输入消息，添加模型后发送"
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
                title="添加作业附件"
                aria-label="上传附件"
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
              {!current && (
                <button
                  type="button"
                  className="setup"
                  onClick={() => configure(true)}
                >
                  添加提供商
                </button>
              )}
              <select
                aria-label="模型"
                value={current?.id ?? ""}
                onChange={(e) => {
                  choose(e.target.value);
                  level("");
                }}
              >
                {!current && <option>暂无可用模型</option>}
                {data.models.map((m) => (
                  <option value={m.id} key={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
              {!!current?.reasoning_efforts.length && (
                <select
                  aria-label="推理强度"
                  value={effort}
                  onChange={(e) => level(e.target.value)}
                >
                  <option value="">默认强度</option>
                  {current.reasoning_efforts.map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              )}
              <button
                aria-label="发送"
                className="primary"
                disabled={write.busy || !text.trim() || !current}
              >
                <ArrowUp />
              </button>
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
