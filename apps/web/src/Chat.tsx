import { useState, useRef, useEffect } from "react";
import { ArrowUp } from "lucide-react";
import { z } from "zod";
import { request, key, list } from "./api";
import { session, message, model, id, status } from "./protocol";
import { Load, useData, useWrite } from "./hooks";
import type { Live } from "./Space";
export function Chat({
  setup,
  modelId,
  choose,
  sid,
  version,
  refresh,
  track,
  open,
  seed,
}: {
  setup: () => void;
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
  const [text, type] = useState(seed),
    [effort, level] = useState("");
  const current = data?.models.find((m) => m.id === modelId) ?? data?.models[0];
  const write = useWrite(refresh);
  const bottom = useRef<HTMLDivElement>(null);
  const count = data?.messages.length;
  useEffect(() => {
    if (count) bottom.current?.scrollIntoView({ block: "nearest" });
  }, [count]);
  const previous = useRef({ payload: "", id: "", session: sid });
  function send() {
    if (!current || !text.trim() || write.busy) return;
    const body = {
      content: text,
      attachments: [],
      model_id: current.id,
      reasoning_effort: current.reasoning_efforts.includes(effort)
        ? effort
        : null,
    };
    const payload = JSON.stringify(body);
    const last = previous.current;
    if (last.payload !== payload) {
      last.payload = payload;
      last.id = crypto.randomUUID();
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
              <p>描述需要整理的信息、要查询的作业或想建立的跟踪计划。</p>
            )}
            {data.messages.map((m) => (
              <div key={m.id} className={m.role}>
                <strong>{m.role === "user" ? "我" : "CampusTalk"}</strong>
                <p>{m.content}</p>
              </div>
            ))}
          </div>
          <form
            className="composer"
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
          >
            {write.error && <p role="alert">{write.error}</p>}
            <textarea
              aria-label="消息"
              disabled={!current || write.busy}
              placeholder={
                current ? "输入消息，Shift + Enter 换行" : "请先添加模型提供商"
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
              {!current && (
                <button type="button" className="setup" onClick={setup}>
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
          <div ref={bottom} />
        </>
      )}
    </Load>
  );
}
