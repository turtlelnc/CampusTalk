import { traceView } from "../../../packages/contracts/src";
import { Brand } from "./Campus";
import "./tokens.css";
import { useSyncExternalStore, useMemo } from "react";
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
  BookOpenCheck,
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
const Workbench = lazy(async () => ({
  default: (await import("./Workbench")).Workbench,
}));
import { Chat, type Draft } from "./Chat";
import { TaskPanel } from "./Task";
const Learning = lazy(() => import("./Learning"));
const Relay = lazy(async () => ({ default: (await import("./Relay")).Relay }));
const Plugins = lazy(async () => ({
  default: (await import("./Trace")).Plugins,
}));
const Settings = lazy(async () => ({
  default: (await import("./Trace")).Settings,
}));
import "./style.css";
import { Login, SchoolPanel } from "./School";
import "./school.css";
import "./trace.css";
type Route = {
  page:
    | "空间"
    | "AI 会话"
    | "学习反馈"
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
  learningReview?: boolean;
};
const paths: Record<Route["page"], string> = {
  空间: "#spaces",
  "AI 会话": "",
  班务与交棒: "#relay",
  班级积分: "#points",
  插件: "#plugins",
  学习反馈: "#learning",
  任务中心: "#tasks",
  "MSH 作业": "#msh",
  "MC 德育": "#mc",
  校园集成: "#campus",
  模型提供商: "#models",
};
function routeHash(r: Route) {
  if (r.page === "AI 会话" && r.id) return "#sessions/" + key(r.id);
  if (r.page === "空间" && r.id) return "#spaces/" + key(r.id);
  return paths[r.page];
}
function initialRoute(): Route {
  if (sessionStorage.getItem("openCampus")) return { page: "校园集成" };
  const target = /^#(spaces|sessions)\/([a-zA-Z0-9_-]{1,100})$/.exec(
    location.hash,
  );
  if (target)
    return { page: target[1] === "spaces" ? "空间" : "AI 会话", id: target[2] };
  return {
    page:
      (Object.keys(paths) as Route["page"][]).find(
        (p) => paths[p] === location.hash,
      ) ?? "AI 会话",
  };
}
const normalized = (name: string) =>
  name.trim().normalize("NFKC").toLowerCase();
function spaceLabels(spaces: { id: string; name: string }[]) {
  const byName = new Map<string, string[]>();
  const labels = new Map<string, string>();
  for (const { id, name } of spaces) {
    const slug = normalized(name);
    const ids = byName.get(slug) ?? [];
    ids.push(id);
    byName.set(slug, ids);
  }
  for (const ids of byName.values()) {
    if (ids.length > 1)
      ids.sort().forEach((id, i) => labels.set(id, " · " + (i + 1)));
  }
  return labels;
}
function narrow() {
  return window.matchMedia("(max-width:800px)");
}
function onResize(update: () => void) {
  const query = narrow();
  query.addEventListener("change", update);
  return () => query.removeEventListener("change", update);
}
const isNarrow = () => narrow().matches;
const pageSize = 20;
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
            {user.data.role === "PARENT" ?
              <Learning key={user.data.id} role="parent" user={user.data.name} reset={reset} /> :
              <Workspace key={user.data.id}
               student={user.data.role === "STUDENT"}
               user={user.data.name}
               reset={reset}
              />}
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
  const [route, select] = useState<Route>(() => student && !location.hash ? {page:"学习反馈"} : initialRoute()),
    [menu, toggle] = useState(false),
    [dialog, prompt] = useState<"" | "重命名" | "创建空间" | "删除会话">(""),
    [newTask, follow] = useState<Task>();
  const [search, searchFor] = useState(""),
    [filter, filterBy] = useState(""),
    [stateFilter, filterState] = useState("");
  const integrations = useData("links", version, (signal) =>
    list("/integrations", integration, signal),
  );
  const [classId, setClassId] = useState("");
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
  const mobile = useSyncExternalStore(onResize, isNarrow);
  const drawer = mobile && menu;
  const control = useRef<HTMLButtonElement>(null);
  const content = useRef<HTMLElement>(null);
  const [visible, showMore] = useState(pageSize);
  const labels = useMemo(() => spaceLabels(data?.spaces ?? []), [data]);
  useEffect(() => {
    toggle(false);
  }, [mobile]);
  useEffect(() => {
    if (drawer) menuRef.current?.querySelector("button")?.focus();
  }, [drawer]);
  function dismiss() {
    toggle(false);
    if (mobile) requestAnimationFrame(() => control.current?.focus());
  }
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
  const trace = useData("trace", version, (signal) =>
    request("/trace", traceView, undefined, "GET", signal),
  );
  const [settings, showSettings] = useState("");
  const navigate = useCallback((r: Route) => {
    showSettings("");
    prompt("");
    notify(false);
    if (r.page === "AI 会话") remember(r);
    select(r);
    toggle(false);
    showMore(pageSize);
    next((n) => n + 1);
    requestAnimationFrame(() => content.current?.focus());
  }, []);
  useEffect(() => {
    const back = () => navigate(initialRoute());
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, [navigate]);
  function go(r: Route) {
    const hash = routeHash(r);
    if (location.hash !== hash)
      history.pushState(null, "", location.pathname + location.search + hash);
    navigate(r);
  }
  if (!data) return <Load error={error} retry={refresh} />;
  const space =
    route.page === "空间"
      ? (data.spaces.find((s) => s.id === route.id) ?? data.spaces[0])
      : undefined;
  const chat = route.page === "AI 会话",
    current = chat ? data.sessions.find((s) => s.id === route.id) : undefined;
  const spaceLabel = (s: { name: string; id: string }) =>
    s.name + (labels.get(s.id) ?? "");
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
  const inTasks = route.page === "任务中心";
  const matches = inTasks
    ? queue.filter(
        (t) =>
          normalized(t.summary ?? "").includes(normalized(filter)) &&
          (!stateFilter || stateFilter === t.status),
      )
    : active;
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
        if (
          e.key === "Escape" &&
          drawer &&
          !dialog &&
          !settings &&
          !document.querySelector("dialog[open]")
        )
          dismiss();
      }}
    >
      <button
        className="skip"
        onClick={() => content.current?.focus()}
        hidden={drawer}
      >
        {tr("跳至正文")}
      </button>
      {drawer && (
        <button
          className="shade"
          tabIndex={-1}
          aria-label={tr("关闭导航")}
          onClick={dismiss}
        />
      )}
      <aside id="navigation" ref={menuRef}>
        <div className="brandRow">
          <Brand />
          {drawer && (
            <button aria-label={tr("关闭导航")} onClick={dismiss}>
              <PanelLeft />
            </button>
          )}
        </div>
        <button className="primary new" onClick={() => go({ page: "AI 会话" })}>
          <SquarePen />
          {tr("新会话")}
        </button>
        <nav>
          <button
            hidden={chat && !route.id && !lastChat.id && !route.sourceId}
            onClick={() => go(lastChat)}
          >
            <MessagesSquare />
            {tr("AI 会话")}
          </button>
          <button
            aria-current={route.page === "任务中心" ? "page" : undefined}
            onClick={() => go({ page: "任务中心" })}
          >
            <Workflow />
            {tr("任务中心")}
            {!!active.length && <small>{active.length}</small>}
          </button>
          <button aria-current={route.page==="学习反馈"?"page":undefined} onClick={()=>go({page:"学习反馈"})}>
            <BookOpenCheck />{tr("学习反馈")}
          </button>
          <button
            aria-current={route.page === "班务与交棒" ? "page" : undefined}
            onClick={() => go({ page: "班务与交棒" })}
          >
            <Handshake />
            {tr("班务与交棒")}
          </button>
          <button
            aria-current={route.page === "班级积分" ? "page" : undefined}
            onClick={() => go({ page: "班级积分" })}
          >
            <Award />
            {tr("班级积分")}
          </button>
          <button
            aria-current={route.page === "插件" ? "page" : undefined}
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
            .filter((s) => normalized(s.name).includes(normalized(search)))
            .map((s) => (
              <button
                key={s.id}
                aria-current={space?.id === s.id ? "page" : undefined}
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
            .filter((s) => normalized(s.title).includes(normalized(search)))
            .map((s) => (
              <button
                key={s.id}
                aria-current={current?.id === s.id ? "page" : undefined}
                onClick={() => go({ page: "AI 会话", id: s.id })}
              >
                <MessageCircle />
                <span>{s.title}</span>
              </button>
            ))}
        </nav>
        <button
          className="settings"
          data-settings
          onClick={() => showSettings("account")}
        >
          <Settings2 />
          {tr("设置")}
        </button>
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
        <Suspense
          fallback={
            <p className="visuallyHidden" role="status">
              {tr("加载中…")}
            </p>
          }
        >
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
        </Suspense>
      )}
      <main ref={content} tabIndex={-1} inert={drawer} aria-label={title}>
        <header className="bar">
          <button
            ref={control}
            aria-controls="navigation"
            aria-expanded={mobile ? menu : !menu}
            aria-label={tr("切换导航")}
            onClick={() => toggle(!menu)}
          >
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
          <header
            className="heading"
            hidden={chat}
            data-compact={mobile && !space}
          >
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
          </header>
          {problem && !dialog && <p role="alert">{problem}</p>}
          <Suspense fallback={<p role="status">{tr("加载中…")}</p>}>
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
                tasks={queue.filter(
                  (t) => route.id && t.session_id === route.id,
                )}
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
                learningReview={route.learningReview}
                seed={
                  source ? tr("关于「") + spaceLabel(source) + tr("」，") : ""
                }
                open={(id) => {
                  if (id !== route.id) go({ page: "AI 会话", id });
                }}
                {...live}
              />
            ) : route.page==="学习反馈" ? (
              <Learning role={student ? "student" : "teacher"} user={user} reset={reset}
                revision={version}
                review={student ? (topic) => {
                  if (!drafts.has("learning-review"))
                    drafts.set("learning-review", {
                      text: tr("请围绕以下知识点帮我复习。先提一个问题，等我回答后再给提示。") + "\n" + topic,
                      files: [], effort: "",
                    });
                  go({ page: "AI 会话", learningReview: true });
                } : undefined}
              />
            ) : route.page === "班务与交棒" || route.page === "班级积分" ? (
              <Relay
                initialTab={route.page === "班级积分" ? "points" : "tasks"}
                canCreateClass={!student}
                {...{ classId, setClassId, version, refresh }}
              />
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
          </Suspense>
        </article>
        <div className="tasks">
          {route.page === "任务中心" && (
            <div className="filters">
              <input
                type="search"
                value={filter}
                onChange={(e) => {
                  filterBy(e.target.value);
                  showMore(pageSize);
                }}
                placeholder={tr("搜索任务")}
                aria-label={tr("搜索任务")}
              />
              <select
                aria-label={tr("按状态筛选")}
                value={stateFilter}
                onChange={(e) => {
                  filterState(e.target.value);
                  showMore(pageSize);
                }}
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
            matches.slice(0, inTasks ? visible : undefined).map((t) => (
              <div key={t.id} hidden={!inTasks}>
                {panel(t)}
              </div>
            ))}
          {inTasks && queue.length > 0 && !matches.length && (
            <p role="status">{tr("没有匹配的任务")}</p>
          )}
          {inTasks && visible < matches.length && (
            <button
              className="outlined"
              onClick={() => showMore((n) => n + pageSize)}
            >
              {tr("加载更多")}
            </button>
          )}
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
