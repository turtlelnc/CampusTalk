import { Providers } from "./Providers";
import { Settings2 } from "lucide-react";
import { useState, useEffect, useCallback, useRef } from "react";
import { createRoot } from "react-dom/client";
import { z } from "zod";
import {
  PanelLeft,
  Plus,
  MessagesSquare,
  Workflow,
  Plug,
  LogOut,
  Folder,
  RefreshCw,
  ChevronRight,
  Sparkles,
  SquarePen,
  Layers,
  MessageCircle,
  Trash2,
} from "lucide-react";
import { request, list, key, mock, GatewayError } from "./api";
import { named, session, task, integration, type Task } from "./protocol";
import { Load, useData, useWrite } from "./hooks";
import { Modal } from "./Editor";
import { Space } from "./Space";
import { Workbench } from "./Workbench";
import { Chat } from "./Chat";
import { TaskPanel } from "./Task";
import "./style.css";
import { Login, SchoolPanel } from "./School";
import "./school.css";
type Route = {
  page:
    | "空间"
    | "AI 会话"
    | "任务中心"
    | "校园集成"
    | "模型提供商"
    | "MSH 作业"
    | "MC 德育";
  id?: string;
  seed?: string;
};
function App() {
  const [online, connect] = useState(navigator.onLine),
    [epoch, bump] = useState(0);
  const reset = useCallback(() => bump((n) => n + 1), []);
  useEffect(() => {
    const update = () => connect(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  const user = useData("auth" + epoch, 0, async (signal) => {
    try {
      return await request("/auth/me", named, undefined, "GET", signal);
    } catch (e) {
      if (e instanceof GatewayError && e.status === 401) return null;
      throw e;
    }
  });
  return (
    <>
      {mock && <div className="notice">本地测试 · 虚构数据</div>}
      {!online && (
        <div role="alert">网络已断开，恢复连接后将重新获取数据。</div>
      )}
      <Load error={user.error} retry={reset}>
        {user.data === null ? (
          <Login refresh={reset} />
        ) : user.data ? (
          <Workspace user={user.data.name} reset={reset} />
        ) : undefined}
      </Load>
    </>
  );
}
function Workspace({ user, reset }: { user: string; reset: () => void }) {
  useEffect(() => {
    sessionStorage.removeItem("openCampus");
  }, []);
  const [conflict, notify] = useState(false);
  const menuRef = useRef<HTMLElement>(null);
  const [version, update] = useState(0);
  const refresh = useCallback(() => update((n) => n + 1), []);
  const [route, select] = useState<Route>(() => ({
      page: sessionStorage.getItem("openCampus")
        ? "校园集成"
        : location.hash === "#spaces"
          ? "空间"
          : "AI 会话",
    })),
    [menu, toggle] = useState(false),
    [dialog, prompt] = useState(""),
    [newTask, follow] = useState<Task>();
  const [modelId, choose] = useState("");
  const [nonce, next] = useState(0);
  const { data, error } = useData("home", version, async (signal) => {
    const [spaces, sessions] = await Promise.all([
      list("/spaces", named, signal),
      list("/sessions", session, signal),
    ]);
    return { spaces, sessions };
  });
  useEffect(() => {
    const changed = () => notify(true);
    window.addEventListener("conflict", changed);
    return () => window.removeEventListener("conflict", changed);
  }, []);
  useEffect(() => {
    if (menu && matchMedia("(max-width:800px)").matches)
      menuRef.current?.querySelector("button")?.focus();
  }, [menu]);
  const tasks = useData("tasks", version, (signal) =>
    list("/tasks", task, signal),
  );
  const { run, error: problem, busy } = useWrite(refresh);
  useEffect(() => {
    window.addEventListener("expired", reset);
    window.addEventListener("online", refresh);
    return () => {
      window.removeEventListener("expired", reset);
      window.removeEventListener("online", refresh);
    };
  }, [refresh, reset]);
  function go(r: Route) {
    notify(false);
    select(r);
    toggle(false);
    next((n) => n + 1);
  }
  if (!data) return <Load error={error} retry={refresh} />;
  const space =
    route.page === "空间"
      ? (data.spaces.find((s) => s.id === route.id) ?? data.spaces[0])
      : undefined;
  const chat = route.page === "AI 会话",
    current = chat ? data.sessions.find((s) => s.id === route.id) : undefined;
  const title = space?.name ?? current?.title ?? (chat ? "新会话" : route.page);
  const live = {
    version,
    refresh,
    track: (id: string) => {
      if (!chat) go({ page: "任务中心" });
      void request("/tasks/" + key(id), task)
        .then((t) => {
          follow(t);
          refresh();
        })
        .catch(refresh);
    },
  };
  const all = tasks.data ?? [];
  const queue =
    newTask && !all.some((t) => t.id === newTask.id) ? [newTask, ...all] : all;
  const active = queue.filter((t) =>
    [
      "queued",
      "running",
      "waiting_input",
      "waiting_approval",
      "cancelling",
    ].includes(t.status),
  );
  return (
    <div
      className={"shell " + (menu ? "flip" : "")}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !dialog) toggle(false);
      }}
    >
      {menu && (
        <button
          className="shade"
          aria-label="关闭导航"
          onClick={() => toggle(false)}
        />
      )}
      <aside ref={menuRef}>
        <div className="brand">
          <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
            <path fill="#08796b" d="M1 5Q9 4 15 10V30Q9 24 1 24Z" />
            <path fill="#12ad92" d="M17 10Q23 4 31 5V24Q23 24 17 30Z" />
            <path fill="#08796b" d="M12 2L16 0L20 2L16 7Z" />
          </svg>
          CampusTalk
        </div>
        <button className="primary new" onClick={() => go({ page: "AI 会话" })}>
          <SquarePen />
          新会话
        </button>
        <nav>
          {(["MSH 作业", "MC 德育"] as const).map((page) => (
            <button
              key={page}
              className={route.page === page ? "on" : ""}
              onClick={() => go({ page })}
            >
              <Plug />
              {page}
            </button>
          ))}
          <button
            className={chat ? "on" : ""}
            onClick={() => go({ page: "AI 会话", id: data.sessions[0]?.id })}
          >
            <MessagesSquare />
            AI 会话
          </button>
          <button
            className={route.page === "任务中心" ? "on" : ""}
            onClick={() => go({ page: "任务中心" })}
          >
            <Workflow />
            任务中心{!!active.length && <small>{active.length}</small>}
          </button>
          <button
            className={route.page === "校园集成" ? "on" : ""}
            onClick={() => go({ page: "校园集成" })}
          >
            <Plug />
            校园集成
          </button>
          <button
            className={route.page === "模型提供商" ? "on" : ""}
            onClick={() => go({ page: "模型提供商" })}
          >
            <Settings2 />
            模型提供商
          </button>
          <h4>
            信息空间
            <button aria-label="创建空间" onClick={() => prompt("创建空间")}>
              <Plus />
            </button>
          </h4>
          {data.spaces.map((s) => (
            <button
              key={s.id}
              className={space?.id === s.id ? "on" : ""}
              onClick={() => go({ page: "空间", id: s.id })}
            >
              <Folder />
              <span>{s.name}</span>
            </button>
          ))}
          {!data.spaces.length && (
            <button onClick={() => prompt("创建空间")}>创建第一个空间</button>
          )}
          <h4>最近会话</h4>
          {data.sessions.map((s) => (
            <button
              key={s.id}
              onClick={() => go({ page: "AI 会话", id: s.id })}
            >
              <MessageCircle />
              <span>{s.title}</span>
            </button>
          ))}
        </nav>
        <footer>
          <b>{user.slice(0, 1)}</b>
          {user}
          <button
            aria-label="退出登录"
            onClick={() =>
              run(async () => {
                await request("/auth/logout", z.object({}), {});
                reset();
              })
            }
          >
            <LogOut />
          </button>
        </footer>
      </aside>
      <main>
        <header className="bar">
          <button aria-label="切换导航" onClick={() => toggle(!menu)}>
            <PanelLeft />
          </button>
          {title !== route.page && (
            <>
              {space ? "信息空间" : route.page}
              <ChevronRight />
            </>
          )}
          <span>{title}</span>
          <button aria-label="刷新" onClick={refresh}>
            <RefreshCw />
          </button>
        </header>
        {conflict && (
          <div role="alert">
            版本冲突，已请求最新数据。请重新核对后再提交。
            <button onClick={() => notify(false)}>关闭</button>
          </div>
        )}
        <article
          className={chat ? "thread" : ""}
          key={route.page + String(route.id)}
        >
          <header className="heading">
            <h1>
              {space && <Layers />}
              {title}
            </h1>
            {space && (
              <button
                className="outlined"
                onClick={() =>
                  go({ page: "AI 会话", seed: "关于「" + space.name + "」，" })
                }
              >
                <Sparkles />
                询问 AI
              </button>
            )}
            {current && (
              <div>
                <button aria-label="重命名" onClick={() => prompt("重命名")}>
                  <SquarePen />
                </button>
                <button
                  aria-label="删除会话"
                  onClick={() => prompt("删除会话")}
                >
                  <Trash2 />
                </button>
              </div>
            )}
          </header>
          {problem && !dialog && <p role="alert">{problem}</p>}
          {space ? (
            <Space key={space.id} id={space.id} {...live} />
          ) : route.page === "空间" ? (
            <button className="primary" onClick={() => prompt("创建空间")}>
              创建第一个空间
            </button>
          ) : chat ? (
            <Chat
              modelId={modelId}
              choose={choose}
              setup={() => go({ page: "模型提供商" })}
              key={nonce}
              sid={route.id}
              seed={route.seed ?? ""}
              open={(id) => {
                if (id !== route.id) go({ page: "AI 会话", id });
              }}
              {...live}
            />
          ) : route.page === "MSH 作业" || route.page === "MC 德育" ? (
            <Workbench msh={route.page === "MSH 作业"} />
          ) : route.page === "模型提供商" ? (
            <Providers {...live} onChat={() => go({ page: "AI 会话" })} />
          ) : route.page === "校园集成" ? (
            <div className="campusGrid">
              <SchoolPanel {...live} />
              <Integrations {...live} />
            </div>
          ) : !tasks.data && !tasks.error ? (
            <p>正在加载任务…</p>
          ) : !queue.length && tasks.data ? (
            <p>暂无任务</p>
          ) : null}
        </article>
        <div className="tasks">
          {tasks.error && <Load error={tasks.error} retry={refresh} />}
          {queue.map((t) => (
            <div
              key={t.id}
              hidden={
                route.page !== "任务中心" &&
                !(chat && route.id && route.id === t.session_id)
              }
            >
              <TaskPanel compact={chat} initial={t} refresh={refresh} />
            </div>
          ))}
        </div>
      </main>
      {dialog && (
        <Modal title={dialog} close={() => prompt("")}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const name = String(
                new FormData(e.currentTarget).get("name") ?? "",
              ).trim();
              void run(async () => {
                if (dialog === "创建空间" && name) {
                  const s = await request(
                    "/spaces",
                    z.object({ id: named.shape.id }),
                    { title: name },
                  );
                  go({ page: "空间", id: s.id });
                } else if (current) {
                  const remove = dialog === "删除会话";
                  await request(
                    "/sessions/" + key(current.id),
                    z.object({}),
                    {
                      expected_revision: current.revision,
                      ...(remove ? {} : { title: name }),
                    },
                    remove ? "DELETE" : "PATCH",
                  );
                  if (remove) go({ page: "AI 会话" });
                } else throw new GatewayError(400, "请输入名称");
                prompt("");
              });
            }}
          >
            {dialog === "删除会话" ? (
              <p>确定删除「{current?.title}」？此操作不可撤销。</p>
            ) : (
              <label>
                名称
                <input
                  name="name"
                  required
                  pattern=".*\S.*"
                  defaultValue={dialog === "重命名" ? current?.title : ""}
                />
              </label>
            )}
            {problem && <p role="alert">{problem}</p>}
            <button className="primary" disabled={busy}>
              {dialog}
            </button>
          </form>
        </Modal>
      )}
    </div>
  );
}
function Integrations({
  version,
  refresh,
}: {
  version: number;
  refresh: () => void;
}) {
  const { data, error } = useData("integrations", version, (signal) =>
    list("/integrations", integration, signal),
  );
  return (
    <Load error={error} retry={refresh}>
      {data &&
        (data.length ? (
          data.map((i) => (
            <section className="panel" key={i.id}>
              <h2>
                <Plug />
                {i.name}
              </h2>
              <p>
                {i.status === "configured"
                  ? "已配置"
                  : i.status === "disconnected"
                    ? "未连接 · 需单独授权"
                    : i.status}
              </p>
            </section>
          ))
        ) : (
          <p>暂无授权的校园集成</p>
        ))}
    </Load>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
