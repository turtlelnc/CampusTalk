import { loadTrace, Plugins, Settings } from "./Trace";
import { useSyncExternalStore } from "react";
import { tr, subscribe, snapshot, locale } from "./i18n";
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
  Puzzle,
  LogOut,
  Folder,
  RefreshCw,
  ChevronRight,
  Sparkles,
  SquarePen,
  Layers,
  MessageCircle,
  Trash2,
  Handshake,
  Award,
} from "lucide-react";
import { request, list, key, mock, GatewayError } from "./api";
import {
  integration,
  states,
  named,
  session,
  task,
  type Task,
} from "./protocol";
import { Load, useData, useWrite } from "./hooks";
import { Modal } from "./Editor";
import { lazy, Suspense } from "react";
function Preview({ children }: { children: import("react").ReactNode }) {
  const [open, set] = useState(false);
  return (
    <details onToggle={(e) => set(e.currentTarget.open)}>
      <summary>{tr("预览与审核")}</summary>
      {open && (
        <Suspense fallback={<p>{tr("加载中…")}</p>}>{children}</Suspense>
      )}
    </details>
  );
}
const Space = lazy(async () => ({ default: (await import("./Space")).Space }));
import { Workbench } from "./Workbench";
import { Chat, type Draft } from "./Chat";
import { TaskPanel } from "./Task";
import { Relay } from "./Relay";
import "./style.css";
import { Login, SchoolPanel } from "./School";
import "./school.css";
import "./trace.css";
type Route = {
  page:
    | "空间"
    | "AI 会话"
    | "任务中心"
    | "校园集成"
    | "模型提供商"
    | "MSH 作业"
    | "MC 德育"
    | "插件"
    | "班务与交棒"
    | "班级积分";
  id?: string;
  sourceId?: string;
};
function initialRoute(): Route {
  if (sessionStorage.getItem("openCampus")) return { page: "校园集成" };
  if (location.hash === "#plugins") return { page: "插件" };
  if (location.hash === "#tasks") return { page: "任务中心" };
  if (location.hash === "#spaces") return { page: "空间" };
  if (location.hash === "#relay") return { page: "班务与交棒" };
  if (location.hash === "#points") return { page: "班级积分" };
  if (location.hash === "#msh") return { page: "MSH 作业" };
  if (location.hash === "#mc") return { page: "MC 德育" };
  const target = /^#(spaces|sessions)\/([a-zA-Z0-9_-]{1,100})$/.exec(
    location.hash,
  );
  return target
    ? { page: target[1] === "spaces" ? "空间" : "AI 会话", id: target[2] }
    : { page: "AI 会话" };
}
function App() {
  const language = useSyncExternalStore(subscribe, snapshot);
  useEffect(() => {
    document.documentElement.lang = locale();
    document.title = "CampusTalk · " + tr("个人智能空间");
  }, [language]);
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
      return await request(
        "/auth/me",
        named.extend({ role: z.string().optional() }),
        undefined,
        "GET",
        signal,
      );
    } catch (e) {
      if (e instanceof GatewayError && e.status === 401) return null;
      throw e;
    }
  });
  return (
    <>
      {mock && <div className="notice">{tr("本地测试 · 虚构数据")}</div>}
      {!online && (
        <div role="alert">{tr("网络已断开，恢复连接后将重新获取数据。")}</div>
      )}
      <Load error={user.error} retry={reset}>
        {user.data === null ? (
          <Login refresh={reset} />
        ) : user.data ? (
          <Suspense fallback={<p role="status">{tr("加载中…")}</p>}>
            <Workspace
              student={user.data.role === "STUDENT"}
              user={user.data.name}
              reset={reset}
            />
          </Suspense>
        ) : undefined}
      </Load>
    </>
  );
}
function Workspace({
  user,
  student,
  reset,
}: {
  student: boolean;
  user: string;
  reset: () => void;
}) {
  useEffect(() => {
    sessionStorage.removeItem("openCampus");
  }, []);
  const [drafts] = useState(() => new Map<string, Draft>());
  const [lastChat, remember] = useState<Route>(() =>
    initialRoute().page === "AI 会话" ? initialRoute() : { page: "AI 会话" },
  );
  const [conflict, notify] = useState(false);
  const menuRef = useRef<HTMLElement>(null);
  const [version, update] = useState(0);
  const refresh = useCallback(() => update((n) => n + 1), []);
  const [route, select] = useState<Route>(initialRoute),
    [menu, toggle] = useState(false),
    [dialog, prompt] = useState<"" | "重命名" | "创建空间" | "删除会话">(""),
    [newTask, follow] = useState<Task>();
  const [search, searchFor] = useState(""),
    [filter, filterBy] = useState(""),
    [stateFilter, filterState] = useState("");
  const integrations = useData("links", version, (signal) =>
    list("/integrations", integration, signal),
  );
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
  const { run, error: problem, busy, clearError } = useWrite(refresh);
  useEffect(() => {
    window.addEventListener("expired", reset);
    window.addEventListener("online", refresh);
    return () => {
      window.removeEventListener("expired", reset);
      window.removeEventListener("online", refresh);
    };
  }, [refresh, reset]);
  const trace = useData("trace", version, loadTrace);
  const [settings, showSettings] = useState("");
  function go(r: Route) {
    showSettings("");
    notify(false);
    if (r.page === "AI 会话") remember(r);
    history.replaceState(
      null,
      "",
      location.pathname +
        location.search +
        (r.page === "班务与交棒"
          ? "#relay"
          : r.page === "班级积分"
            ? "#points"
            : r.page === "插件"
              ? "#plugins"
          : r.page === "任务中心"
            ? "#tasks"
            : r.page === "MSH 作业"
              ? "#msh"
              : r.page === "MC 德育"
                ? "#mc"
                : r.id && (r.page === "空间" || r.page === "AI 会话")
                  ? "#" +
                    (r.page === "空间" ? "spaces" : "sessions") +
                    "/" +
                    key(r.id)
                  : ""),
    );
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
  const normalized = (name: string) =>
    name.trim().normalize("NFKC").toLowerCase();
  const spaceLabel = (s: { name: string; id: string }) => {
    const matches = data.spaces.filter(
      (item) => normalized(item.name) === normalized(s.name),
    );
    if (matches.length < 2) return s.name;
    const ids = matches.map((item) => item.id).sort();
    return s.name + " · " + (ids.indexOf(s.id) + 1);
  };
  const source = data.spaces.find((s) => s.id === route.sourceId);
  const ask = () => {
    if (space) go({ page: "AI 会话", sourceId: space.id });
  };
  const title =
    (space ? spaceLabel(space) : undefined) ??
    current?.title ??
    (chat ? tr("新会话") : tr(route.page));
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
  const panel = (t: Task) => (
    <div className="turnResult" key={t.id}>
      {!chat &&
        t.session_id &&
        data.sessions.some((s) => s.id === t.session_id) && (
          <button onClick={() => go({ page: "AI 会话", id: t.session_id })}>
            {tr("返回会话")}
          </button>
        )}
      <TaskPanel compact={chat} initial={t} refresh={refresh} />
      {data.spaces
        .filter((s) =>
          t.artifacts?.some((item) => item.type === "text" && item.id === s.id),
        )
        .map((s) => (
          <div key={s.id}>
            <Preview>
              <Space
                id={s.id}
                ask={() => go({ page: "AI 会话", sourceId: s.id })}
                {...live}
              />
            </Preview>
            <button
              className="outlined"
              key={s.id}
              onClick={() => go({ page: "空间", id: s.id })}
            >
              <Folder />
              {tr("打开空间 ·")} {spaceLabel(s)}
            </button>
          </div>
        ))}
    </div>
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
          aria-label={tr("关闭导航")}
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
          {tr("新会话")}
        </button>
        <nav>
          <button className={chat ? "on" : ""} onClick={() => go(lastChat)}>
            <MessagesSquare />
            {tr("AI 会话")}
          </button>
          <button
            className={route.page === "任务中心" ? "on" : ""}
            onClick={() => go({ page: "任务中心" })}
          >
            <Workflow />
            {tr("任务中心")}
            {!!active.length && <small>{active.length}</small>}
          </button>
          <button
            className={route.page === "班务与交棒" ? "on" : ""}
            onClick={() => go({ page: "班务与交棒" })}
          >
            <Handshake />
            {tr("班务与交棒")}
          </button>
          <button
            className={route.page === "班级积分" ? "on" : ""}
            onClick={() => go({ page: "班级积分" })}
          >
            <Award />
            {tr("班级积分")}
          </button>
          <button
            className={route.page === "插件" ? "on" : ""}
            onClick={() => go({ page: "插件" })}
          >
            <Puzzle />
            {tr("插件")}
            {!!trace.data?.proposals.length && (
              <small aria-label={tr("管理变更待审核")}>
                {trace.data.proposals.length}
              </small>
            )}
          </button>
          <input
            type="search"
            className="search"
            placeholder={tr("搜索会话与空间")}
            aria-label={tr("搜索会话与空间")}
            value={search}
            onChange={(e) => searchFor(e.target.value)}
          />{" "}
          <h4>
            {tr("信息空间")}
            <button
              aria-label={tr("创建空间")}
              onClick={() => prompt("创建空间")}
            >
              <Plus />
            </button>
          </h4>
          {data.spaces
            .filter((s) => s.name.includes(search))
            .map((s) => (
              <button
                key={s.id}
                className={space?.id === s.id ? "on" : ""}
                onClick={() => go({ page: "空间", id: s.id })}
              >
                <Folder />
                <span>{spaceLabel(s)}</span>
              </button>
            ))}
          {!data.spaces.length && (
            <button onClick={() => prompt("创建空间")}>
              {tr("创建第一个空间")}
            </button>
          )}
          <h4>{tr("最近会话")}</h4>
          {data.sessions
            .filter((s) => s.title.includes(search))
            .map((s) => (
              <button
                key={s.id}
                onClick={() => go({ page: "AI 会话", id: s.id })}
              >
                <MessageCircle />
                <span>{s.title}</span>
              </button>
            ))}
        </nav>
        <details className="settings">
          <summary
            onClick={(e) => {
              e.preventDefault();
              showSettings("account");
            }}
          >
            <Settings2 />
            {tr("设置")}
          </summary>
        </details>
        <footer>
          <b>{user.slice(0, 1)}</b>
          <span>{user}</span>
          <button
            aria-label={tr("退出登录")}
            onClick={() =>
              run(async () => {
                await request("/auth/logout", z.object({}), {});
                history.replaceState(
                  null,
                  "",
                  location.pathname + location.search,
                );
                reset();
              })
            }
          >
            <LogOut />
          </button>
        </footer>
      </aside>
      {settings && (
        <Settings
          initial={settings}
          user={user}
          student={student}
          data={trace.data}
          error={trace.error}
          refresh={refresh}
          close={() => showSettings("")}
          go={(page) => go({ page })}
        />
      )}
      <main>
        <header className="bar">
          <button aria-label={tr("切换导航")} onClick={() => toggle(!menu)}>
            <PanelLeft />
          </button>
          {!chat && title !== tr(route.page) && (
            <>
              {space ? tr("信息空间") : tr(route.page)}
              <ChevronRight />
            </>
          )}
          <span>{chat && !route.id ? tr("校语") : title}</span>
          {current && (
            <>
              <button
                aria-label={tr("重命名")}
                onClick={() => prompt("重命名")}
              >
                <SquarePen />
              </button>
              <button
                aria-label={tr("删除会话")}
                onClick={() => prompt("删除会话")}
              >
                <Trash2 />
              </button>
            </>
          )}
          <button aria-label={tr("刷新")} onClick={refresh}>
            <RefreshCw />
          </button>
        </header>
        {conflict && (
          <div role="alert">
            {tr("版本冲突，已请求最新数据。请重新核对后再提交。")}
            <button onClick={() => notify(false)}>{tr("关闭")}</button>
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
              <button className="outlined" onClick={ask}>
                <Sparkles />
                {tr("询问 AI")}
              </button>
            )}
            {current && (
              <div>
                <button
                  aria-label={tr("重命名")}
                  onClick={() => prompt("重命名")}
                >
                  <SquarePen />
                </button>
                <button
                  aria-label={tr("删除会话")}
                  onClick={() => prompt("删除会话")}
                >
                  <Trash2 />
                </button>
              </div>
            )}
          </header>
          {problem && !dialog && <p role="alert">{problem}</p>}
          {space ? (
            <Space
              sessionId={
                queue.find((t) =>
                  t.artifacts?.some(
                    (a) => a.type === "text" && a.id === space.id,
                  ),
                )?.session_id
              }
              key={space.id}
              id={space.id}
              ask={ask}
              {...live}
            />
          ) : route.page === "空间" ? (
            <button className="primary" onClick={() => prompt("创建空间")}>
              {tr("创建第一个空间")}
            </button>
          ) : route.page === "插件" ? (
            <Load error={trace.error} retry={refresh}>
              {trace.data && <Plugins data={trace.data} refresh={refresh} />}
            </Load>
          ) : chat ? (
            <Chat
              guide={() => showSettings("guide")}
              plugins={trace.data?.personal.plugins ?? []}
              student={student}
              links={integrations.data ?? []}
              tasks={queue.filter((t) => route.id && t.session_id === route.id)}
              panel={panel}
              campus={() => go({ page: "校园集成" })}
              modelId={modelId}
              choose={choose}
              drafts={drafts}
              source={
                source && {
                  id: source.id,
                  name: spaceLabel(source),
                  back: () => go({ page: "空间", id: source.id }),
                }
              }
              key={nonce}
              sid={route.id}
              seed={
                source ? tr("关于「") + spaceLabel(source) + tr("」，") : ""
              }
              open={(id) => {
                if (id !== route.id) go({ page: "AI 会话", id });
              }}
              {...live}
            />
          ) : route.page === "班务与交棒" ? (
            <Relay initialTab="tasks" canCreateClass={!student} />
          ) : route.page === "班级积分" ? (
            <Relay initialTab="points" canCreateClass={!student} />
          ) : route.page === "MSH 作业" || route.page === "MC 德育" ? (
            <>
              <div className="segments">
                {(["MSH 作业", "MC 德育"] as const).map((page) => (
                  <button
                    key={page}
                    aria-pressed={route.page === page}
                    onClick={() => go({ page })}
                  >
                    {tr(page)}
                  </button>
                ))}
              </div>
              <Workbench msh={route.page === "MSH 作业"} />
            </>
          ) : route.page === "模型提供商" ? (
            <Providers {...live} onChat={() => go(lastChat)} />
          ) : route.page === "校园集成" ? (
            <div className="campusGrid">
              <SchoolPanel {...live} />
              <section className="panel">
                <h2>{tr("校园服务")}</h2>
                {integrations.data?.map((link) => (
                  <p key={link.id}>
                    {link.name}　
                    {link.status === "configured"
                      ? tr("已授权")
                      : link.reason === "unconfigured"
                        ? tr("学校尚未接入，请联系管理员配置服务")
                        : tr("请联系管理员授权班级和作业")}
                  </p>
                ))}
              </section>
            </div>
          ) : !tasks.data && !tasks.error ? (
            <p>{tr("正在加载任务…")}</p>
          ) : !queue.length && tasks.data ? (
            <section className="panel">
              <h2>{tr("暂无任务")}</h2>
              <p>
                {tr(
                  "在 AI 会话中发送消息后，可以在这里跟踪执行进度、审批工具调用和补充信息。",
                )}
              </p>
              <button className="outlined" onClick={() => go(lastChat)}>
                {tr("前往 AI 会话")}
              </button>
            </section>
          ) : null}
        </article>
        <div className="tasks">
          {route.page === "任务中心" && (
            <div className="filters">
              <input
                type="search"
                value={filter}
                onChange={(e) => filterBy(e.target.value)}
                placeholder={tr("搜索任务")}
                aria-label={tr("搜索任务")}
              />
              <select
                aria-label={tr("按状态筛选")}
                value={stateFilter}
                onChange={(e) => filterState(e.target.value)}
              >
                <option value="">{tr("全部状态")}</option>
                {Object.entries(states)
                  .filter(([key]) => key !== "awaiting_approval")
                  .map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
              </select>
            </div>
          )}
          {tasks.error && <Load error={tasks.error} retry={refresh} />}
          {!chat &&
            queue
              .filter((t) =>
                route.page === "任务中心"
                  ? (t.summary ?? "").includes(filter) &&
                    (!stateFilter || stateFilter === t.status)
                  : active.includes(t),
              )
              .map((t) => (
                <div key={t.id} hidden={route.page !== "任务中心"}>
                  {panel(t)}
                </div>
              ))}{" "}
        </div>
      </main>
      {dialog && (
        <Modal
          title={tr(dialog)}
          close={() => {
            clearError();
            prompt("");
          }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const name = String(
                new FormData(e.currentTarget).get("name") ?? "",
              ).trim();
              void run(async () => {
                if (dialog === "创建空间" && !name)
                  throw new GatewayError(422, tr("请输入空间名称"));
                if (dialog === "创建空间" && name) {
                  if (
                    data.spaces.some(
                      (s) => normalized(s.name) === normalized(name),
                    )
                  )
                    throw new GatewayError(
                      422,
                      tr("已有同名空间，请更换名称或从侧栏打开已有空间。"),
                    );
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
                } else throw new GatewayError(400, tr("请输入名称"));
                prompt("");
              });
            }}
          >
            {dialog === "删除会话" ? (
              <p>
                {tr("确定删除「")}
                {current?.title}
                {tr("」？此操作不可撤销。")}
              </p>
            ) : (
              <label>
                {tr("名称")}
                <input
                  name="name"
                  onChange={clearError}
                  required
                  pattern=".*\S.*"
                  defaultValue={dialog === "重命名" ? current?.title : ""}
                />
              </label>
            )}
            {problem && <p role="alert">{problem}</p>}
            <button className="primary" disabled={busy}>
              {tr(dialog)}
            </button>
          </form>
        </Modal>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
