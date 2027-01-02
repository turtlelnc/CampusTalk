import { createElement, useState } from "react";
import { z } from "zod";
import {
  Puzzle,
  Plus,
  SlidersHorizontal,
  Unplug,
  Sparkles,
  ArrowLeft,
  BookOpen,
  Brain,
  UserRound,
  GraduationCap,
  Plug,
  School,
  NotebookPen,
  Award,
  Blocks,
  WandSparkles,
  X,
  RefreshCw,
} from "lucide-react";
import {
  traceView,
  connectorKind,
  extension,
  officialIndex,
  scopeName,
  type traceAction,
} from "../../../packages/contracts/src";
import { request } from "./api";
import { useWrite, Load } from "./hooks";
import { Language } from "./Language";
import { Modal } from "./Editor";
import { tr } from "./i18n";

export type Trace = z.infer<typeof traceView>;
type Action = z.infer<typeof traceAction>["action"];
type Plugin = z.infer<typeof extension>;
type Kind = z.infer<typeof connectorKind>;
type Props = { data: Trace; refresh: () => void };
function useTrace({ data, refresh }: Props) {
  const w = useWrite(refresh);
  function act(action: Action) {
    return w.run(async () => {
      await request("/trace/action", traceView, {
        revision:
          action.op === "preferences" ? data.revision : data.schoolRevision,
        action,
      });
    });
  }
  function save(update: Partial<Trace["personal"]>) {
    return act({ op: "preferences", value: { ...data.personal, ...update } });
  }
  return { ...w, act, save };
}
function Memory(props: Props) {
  const { enabled, memories, budget } = props.data.personal;
  const { save, error, busy } = useTrace(props);
  const [edit, index] = useState(-1);
  return (
    <fieldset disabled={busy}>
      <div className="traceRow">
        <label>{tr("跨会话记忆")}</label>
        <input
          type="checkbox"
          role="switch"
          aria-label={tr("跨会话记忆")}
          checked={enabled}
          onChange={() => save({ enabled: !enabled })}
        />
      </div>
      <p>
        {tr("开启后，发送“记住：”加偏好。最近 20 条会随请求发送给所选模型。")}
      </p>
      <label className="traceRow">
        <span>{tr("允许 AI 检索近期对话原文")}</span>
        <input
          type="checkbox"
          role="switch"
          checked={!!props.data.personal.history}
          onChange={(e) => save({ history: e.target.checked })}
        />
      </label>
      {memories.map((item, i) => (
        <div className="traceRow" key={i}>
          <span>{item}</span>
          <button onClick={() => index(i)}>{tr("编辑")}</button>
          <button
            onClick={() => {
              index(-1);
              void save({ memories: memories.filter((_, j) => j !== i) });
            }}
          >
            {tr("忘记")}
          </button>
        </div>
      ))}
      <form
        key={edit + ":" + props.data.revision}
        onSubmit={(e) => {
          e.preventDefault();
          const note = String(new FormData(e.currentTarget).get("note")).trim();
          if (!note) return;
          void save({
            memories:
              edit === -1
                ? [...memories, note]
                : memories.map((x, i) => (i === edit ? note : x)),
          });
          index(-1);
        }}
      >
        <textarea
          name="note"
          required
          maxLength={400}
          aria-label={tr("教学偏好")}
          placeholder={tr("例如：讲解错题时先给提示，再给答案")}
          defaultValue={memories[edit] ?? ""}
        />
        <button className="primary">{tr("保存")}</button>
      </form>
      <h3>CampusTrace Harness</h3>
      <label className="traceRow">
        {tr("每个任务最多调用工具次数")}
        <select
          value={budget}
          onChange={(e) => save({ budget: Number(e.target.value) })}
        >
          {Array.from({ length: 16 }, (_, i) => (
            <option key={i}>{i + 1}</option>
          ))}
        </select>
      </label>
      {error && <p role="alert">{error}</p>}
    </fieldset>
  );
}
const labels = {
  members: "成员管理",
  connectors: "连接器",
  profile: "学校资料",
} as const;
function Management(props: Props) {
  const { members, scopes, school, superAdmin } = props.data;
  const { act, error, busy } = useTrace(props);
  return (
    <fieldset disabled={busy}>
      <h3>{school}</h3>
      {scopes.includes("profile") && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void act({
              op: "rename",
              name: String(new FormData(e.currentTarget).get("name")),
            });
          }}
        >
          <input
            name="name"
            required
            maxLength={80}
            aria-label={tr("学校名称")}
            defaultValue={school}
          />
          <button>{tr("保存")}</button>
        </form>
      )}
      {members.map((m) => (
        <div className="grant" key={m.username}>
          <div className="traceRow">
            <strong>{m.username}</strong>
            <button
              disabled={!superAdmin && !!m.scopes.length}
              onClick={() => {
                if (
                  confirm(
                    m.username + " · " + tr(m.active ? "停用账号" : "启用账号"),
                  )
                )
                  void act({
                    op: "member",
                    username: m.username,
                    active: !m.active,
                  });
              }}
            >
              {tr(m.active ? "停用账号" : "启用账号")}
            </button>
          </div>
          {superAdmin &&
            scopeName.options.map((s) => (
              <label key={s}>
                <input
                  type="checkbox"
                  checked={m.scopes.includes(s)}
                  onChange={(e) =>
                    act({
                      op: "grant",
                      username: m.username,
                      scopes: e.target.checked
                        ? [...m.scopes, s]
                        : m.scopes.filter((x) => x !== s),
                    })
                  }
                />
                {tr(labels[s])}
              </label>
            ))}
        </div>
      ))}
      {error && <p role="alert">{error}</p>}
    </fieldset>
  );
}
export function Settings({
  initial,
  user,
  student,
  data,
  refresh,
  close,
  go,
  error,
}: {
  initial: string;
  user: string;
  student: boolean;
  data?: Trace;
  error?: string;
  refresh: () => void;
  close: () => void;
  go: (
    page: "模型提供商" | "校园集成" | "MSH 作业" | "MC 德育" | "插件",
  ) => void;
}) {
  const [tab, set] = useState(initial),
    [filter, search] = useState("");
  const pages = [
    ["account", tr("账户"), UserRound],
    ["guide", tr("新手引导"), BookOpen],
    ...(!student ? [["memory", tr("记忆"), Brain] as const] : []),
    ...(data?.scopes.length
      ? [["management", tr("学校管理"), GraduationCap] as const]
      : []),
  ] as const;
  const icons = {
    模型提供商: Plug,
    校园集成: School,
    "MSH 作业": NotebookPen,
    "MC 德育": Award,
    插件: Puzzle,
  };
  const links = student
    ? (["模型提供商", "插件"] as const)
    : (["模型提供商", "插件", "校园集成", "MSH 作业", "MC 德育"] as const);
  return (
    <Modal title={tr("设置")} close={close}>
      <div className="prefs">
        <div className="prefsNav">
          <button onClick={close}>
            <ArrowLeft />
            {tr("返回应用")}
          </button>
          <input
            type="search"
            aria-label={tr("搜索设置")}
            placeholder={tr("搜索设置")}
            value={filter}
            onChange={(e) => search(e.target.value)}
          />
          {pages.map(
            ([id, label, Icon]) =>
              label.toLowerCase().includes(filter.toLowerCase()) && (
                <button
                  key={id}
                  aria-pressed={tab === id}
                  onClick={() => set(id)}
                >
                  <Icon />
                  {label}
                </button>
              ),
          )}
          {links.map(
            (l) =>
              tr(l).toLowerCase().includes(filter.toLowerCase()) && (
                <button key={l} onClick={() => go(l)}>
                  {createElement(icons[l])}
                  {tr(l)}
                </button>
              ),
          )}
        </div>
        <section>
          <h2>{pages.find(([id]) => id === tab)?.[1]}</h2>
          {tab === "account" ? (
            <>
              <div className="traceRow">
                <span>{tr("姓名")}</span>
                <strong>{user}</strong>
              </div>
              <div className="traceRow">
                <span>{tr("身份")}</span>
                {tr(
                  student
                    ? "学生"
                    : data?.superAdmin
                      ? "超级管理员"
                      : data?.scopes.length
                        ? "管理员"
                        : "教师",
                )}
              </div>
              {data?.school && (
                <div className="traceRow">
                  <span>{tr("学校名称")}</span>
                  {data.school}
                </div>
              )}
              <div className="traceRow">
                <span>{tr("语言")}</span>
                <Language />
              </div>
              <div className="traceRow">
                <span>CampusTalk</span>
                {__CAMPUS_VERSION__}
              </div>
              <h3>CampusTrace Harness / 校迹明鉴</h3>
            </>
          ) : tab === "guide" ? (
            <>
              <h3>DeepSeek</h3>
              <ol>
                <li>
                  <a
                    href="https://platform.deepseek.com/api_keys"
                    target="_blank"
                    rel="noreferrer"
                  >
                    {tr("创建 DeepSeek API Key")}
                  </a>
                </li>
                <li>
                  {tr(
                    "选择 DeepSeek，核对模型 ID，将密钥粘贴到 API Key 输入框并保存。",
                  )}
                </li>
                <li>{tr("测试连接后开始新会话。请勿把密钥发到聊天中。")}</li>
              </ol>
              <button className="primary" onClick={() => go("模型提供商")}>
                {tr("模型提供商")}
              </button>
            </>
          ) : (
            <Load error={error} retry={refresh}>
              {data &&
                (tab === "memory" ? (
                  <Memory data={data} refresh={refresh} />
                ) : (
                  <Management data={data} refresh={refresh} />
                ))}
            </Load>
          )}
        </section>
      </div>
    </Modal>
  );
}
function Connections(props: Props) {
  const { connectors, scopes, proposals } = props.data;
  const { act, error, busy, run } = useTrace(props);
  const [proposal, review] = useState<Trace["proposals"][number]>();
  const [kind, select] = useState<Kind>(),
    [preview, show] = useState("");
  const api = kind && ["Feishu", "DingTalk", "Notion"].includes(kind);
  return (
    <fieldset disabled={busy}>
      {proposals.map((p) => (
        <div key={p.id} className="traceRow">
          <span>
            {p.action.op === "rename"
              ? tr("学校名称") + " → " + p.action.name
              : p.action.op === "member"
                ? p.action.username +
                  " · " +
                  tr(p.action.active ? "启用账号" : "停用账号")
                : tr(p.action.op === "connect" ? "连接" : "断开连接") +
                  " · " +
                  p.action.kind}
          </span>
          {[true, false].map((accept) => (
            <button
              key={String(accept)}
              disabled={accept && p.revision !== props.data.schoolRevision}
              onClick={() => {
                if (accept && p.action.op === "connect") {
                  review(p);
                  select(p.action.kind);
                } else void act({ op: "confirm", proposal: p.id, accept });
              }}
            >
              {tr(accept ? "确认" : "拒绝")}
            </button>
          ))}
        </div>
      ))}
      {!scopes.includes("connectors") && (
        <p>{tr("请联系学校管理员授权连接器")}</p>
      )}
      {connectorKind.options.map((k) => {
        const link = connectors.find((c) => c.kind === k);
        return (
          <div key={k} className="traceRow">
            <span className="glyph">
              <Blocks />
            </span>
            <div>
              <strong>
                {k === "Feishu"
                  ? tr("飞书")
                  : k === "DingTalk"
                    ? tr("钉钉")
                    : k}
              </strong>
              <div>{link?.url}</div>
            </div>
            {link && (
              <>
                <button
                  onClick={() =>
                    run(async () => {
                      show(
                        (
                          await request(
                            "/trace/read",
                            z.object({ content: z.string() }),
                            { kind: k },
                          )
                        ).content,
                      );
                    })
                  }
                >
                  {tr("读取")}
                </button>
                <button
                  aria-label={tr("断开连接") + " " + k}
                  onClick={() => {
                    if (confirm(tr("断开连接") + " " + k))
                      void act({ op: "disconnect", kind: k });
                  }}
                >
                  <Unplug />
                </button>
              </>
            )}
            {scopes.includes("connectors") && (
              <button
                className="outlined"
                onClick={() => {
                  review(undefined);
                  select(k);
                }}
              >
                {tr(link ? "配置" : "连接")}
              </button>
            )}
          </div>
        );
      })}
      {kind && (
        <Modal title={kind} close={() => select(undefined)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget),
                url = String(f.get("url") ?? ""),
                token = String(f.get("token") ?? "");
              if (proposal)
                void act({
                  op: "confirm",
                  proposal: proposal.id,
                  accept: true,
                  token: token || undefined,
                });
              else
                void act(
                  token
                    ? { op: "credential", kind, url, token }
                    : { op: "connect", kind, url },
                );
              select(undefined);
            }}
          >
            {!api && (
              <label>
                {tr("已授权的 HTTPS 地址")}
                <input
                  name="url"
                  type="url"
                  required
                  readOnly={!!proposal}
                  defaultValue={
                    proposal?.action.op === "connect" ? proposal.action.url : ""
                  }
                />
              </label>
            )}
            <label>
              Access Token
              <input
                name="token"
                type="password"
                autoComplete="off"
                required={!!api}
              />
            </label>
            <button className="primary">{tr("保存")}</button>
          </form>
        </Modal>
      )}
      {preview && (
        <Modal title={tr("数据预览")} close={() => show("")}>
          <pre>{preview}</pre>
        </Modal>
      )}
      {error && <p role="alert">{error}</p>}
    </fieldset>
  );
}
export function Plugins(props: Props) {
  const [tab, set] = useState(
      props.data.proposals.length ? "connect" : "installed",
    ),
    [source, pick] = useState(officialIndex as string),
    [items, list] = useState<Plugin[]>([]),
    [dialog, open] = useState<"sources" | "plugin">(),
    [editing, edit] = useState<Plugin>(),
    [filter, search] = useState("");
  const { plugins, sources } = props.data.personal;
  const { save, busy, error, run } = useTrace(props);
  function discover(url: string) {
    pick(url);
    list([]);
    void run(async () => {
      const result = await request(
        "/trace/catalog",
        z.object({ items: z.array(extension) }),
        { source: url },
      );
      list(result.items);
    });
  }
  function configure(p?: Plugin) {
    edit(p);
    open("plugin");
  }
  function replace(p: Plugin) {
    void save({ plugins: plugins.map((x) => (x.name === p.name ? p : x)) });
  }
  return (
    <section className="plugins">
      <header>
        <p>{tr("核心至简，扩展无限。")}</p>
        <button className="primary" onClick={() => configure()}>
          <Plus />
          {tr("添加插件")}
        </button>
      </header>
      <div className="segments">
        {(
          [
            ["installed", "已安装"],
            ["discover", "发现"],
            ["connect", "连接器"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            aria-pressed={id === tab}
            onClick={() => {
              set(id);
              if (id === "discover") discover(source);
            }}
          >
            {tr(label)}
          </button>
        ))}
      </div>
      {tab === "connect" ? (
        <Connections {...props} />
      ) : (
        <fieldset disabled={busy}>
          {tab === "discover" ? (
            <div className="catalog">
              <select
                aria-label={tr("索引源")}
                value={source}
                onChange={(e) => discover(e.target.value)}
              >
                {sources.map((s) => (
                  <option key={s} value={s}>
                    {s === officialIndex ? "CampusTalk" : s}
                  </option>
                ))}
              </select>
              <button aria-label={tr("刷新")} onClick={() => discover(source)}>
                <RefreshCw />
              </button>
              <button onClick={() => open("sources")}>
                <SlidersHorizontal />
                {tr("索引源")}
              </button>
              <input
                type="search"
                placeholder={tr("搜索插件")}
                value={filter}
                onChange={(e) => search(e.target.value)}
              />
            </div>
          ) : (
            <div className="traceRow">
              <span className="glyph">
                <Sparkles />
              </span>
              <div>
                <strong>CampusTrace Harness</strong>
                <div>校迹明鉴 · {props.data.personal.budget}</div>
              </div>
            </div>
          )}
          {busy && <p role="status">{tr("加载中…")}</p>}
          {tab === "discover" && !busy && !items.length && !error && (
            <p>{tr("索引暂无插件")}</p>
          )}
          {(tab === "discover" ? items : plugins)
            .filter((p) => tab !== "discover" || p.name.includes(filter))
            .map((p) => (
              <div className="traceRow" key={p.name}>
                <span className="glyph">
                  <Puzzle />
                </span>
                <div>
                  <strong>{p.name}</strong>
                  <div>{p.prompt.slice(0, 100)}</div>
                </div>
                {tab === "installed" ? (
                  <>
                    <button onClick={() => configure(p)}>{tr("配置")}</button>
                    <input
                      type="checkbox"
                      role="switch"
                      aria-label={p.name}
                      checked={p.enabled}
                      onChange={() => replace({ ...p, enabled: !p.enabled })}
                    />
                    <button
                      aria-label={tr("卸载") + " " + p.name}
                      onClick={() => {
                        if (confirm(tr("卸载") + " " + p.name))
                          void save({
                            plugins: plugins.filter((x) => x.name !== p.name),
                          });
                      }}
                    >
                      <X />
                    </button>
                  </>
                ) : (
                  <button
                    disabled={plugins.some((x) => x.name === p.name)}
                    onClick={() => configure(p)}
                  >
                    {tr(
                      plugins.some((x) => x.name === p.name)
                        ? "已安装"
                        : "安装",
                    )}
                  </button>
                )}
              </div>
            ))}
        </fieldset>
      )}
      {error && (
        <p role="alert">
          {tab === "discover" ? tr("请检查索引地址、list.md 和插件清单。") : ""}{" "}
          {error}
        </p>
      )}
      {dialog === "sources" && (
        <Modal title={tr("索引源")} close={() => open(undefined)}>
          {sources.map((s) => (
            <div className="traceRow" key={s}>
              <span>{s}</span>
              {s !== officialIndex && (
                <button
                  onClick={() => {
                    void save({ sources: sources.filter((x) => x !== s) });
                    if (source === s) {
                      pick(officialIndex);
                      list([]);
                    }
                  }}
                >
                  {tr("移除")}
                </button>
              )}
            </div>
          ))}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const url = String(new FormData(e.currentTarget).get("url"))
                .trim()
                .replace(/\/$/, "");
              void save({ sources: [...new Set([...sources, url])] }).then(() =>
                discover(url),
              );
              open(undefined);
              pick(url);
              list([]);
            }}
          >
            <label>
              {tr("GitHub 仓库或已授权的 JSON 地址")}
              <input
                type="url"
                name="url"
                required
                placeholder="https://github.com/…"
              />
            </label>
            <button className="primary">{tr("添加")}</button>
          </form>
        </Modal>
      )}
      {dialog === "plugin" && (
        <Modal
          key={editing?.name}
          title={tr("对话插件")}
          close={() => open(undefined)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget),
                name = String(f.get("name")).trim(),
                prompt = String(f.get("prompt")).trim();
              const plugin = { name, prompt, enabled: true };
              if (plugins.some((x) => x.name === name)) {
                if (editing?.name !== name) {
                  alert(tr("名称已存在"));
                  return;
                }
                replace({ ...plugin, enabled: editing.enabled });
              } else void save({ plugins: [...plugins, plugin] });
              open(undefined);
            }}
          >
            {!editing && (
              <label>
                {tr("导入 plugin.json")}
                <input
                  type="file"
                  accept=".json"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    try {
                      if (file.size > 16384) throw Error();
                      const plugin = extension
                        .omit({ enabled: true })
                        .parse(JSON.parse(await file.text()));
                      if (plugins.some((p) => p.name === plugin.name)) {
                        alert(tr("名称已存在"));
                        return;
                      }
                      edit({ ...plugin, enabled: true });
                    } catch {
                      alert(tr("无效插件清单"));
                    }
                  }}
                />
              </label>
            )}
            <label>
              {tr("名称")}
              <input
                name="name"
                required
                maxLength={64}
                readOnly={!!editing}
                defaultValue={editing?.name}
              />
            </label>
            <label>
              {tr("点击插件时填入会话的内容")}
              <textarea
                rows={6}
                name="prompt"
                maxLength={1800}
                required
                defaultValue={editing?.prompt}
              />
            </label>
            <button className="primary">
              <WandSparkles />
              {tr("保存")}
            </button>
          </form>
        </Modal>
      )}
    </section>
  );
}
