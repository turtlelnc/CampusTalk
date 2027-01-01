import { tr } from "./i18n";
import { z } from "zod";
import { useState, useEffect } from "react";
import { LayoutDashboard, Layers3, NotebookText } from "lucide-react";
import { schema, view, row, fact, type Fact } from "./protocol";
import { key, list, stream, request, mock } from "./api";
import { useData, Load, useWrite } from "./hooks";
import { Queue, Review } from "./Review";
import { Block } from "./Views";
export type Live = {
  version: number;
  refresh: () => void;
  track: (id: string) => void;
};
export function Space({
  id,
  ask,
  sessionId,
  ...live
}: Live & { sessionId?: string; id: string; ask: () => void }) {
  const [tab, show] = useState("空间概览"),
    [selected, inspect] = useState<Fact>(),
    [pendingOnly, filter] = useState(false);
  const url = "/spaces/" + key(id);
  const refresh = live.refresh;
  const write = useWrite(refresh);
  const snapshot = useData(url + "changes", live.version, (signal) =>
    mock
      ? Promise.resolve(undefined)
      : request(
          url,
          z.object({
            revision: z.number(),
            changes: z
              .array(z.object({ id: z.string(), description: z.string() }))
              .optional(),
            archived: z.array(row.omit({ values: true })).optional(),
          }),
          undefined,
          "GET",
          signal,
        ),
  );
  const review = (id: string, decision: string) =>
    write.run(async () => {
      await request(url + "/review", z.object({}), {
        id,
        decision,
        expected_revision: snapshot.data?.revision,
      });
    });
  useEffect(() => {
    if (mock) return;
    const ctl = new AbortController();
    let timer: number;
    async function subscribe() {
      try {
        const snapshot = await request(
          url,
          z.object({ seq: z.number() }),
          undefined,
          "GET",
          ctl.signal,
        );
        refresh();
        await stream(id, snapshot.seq, ctl.signal, refresh, "spaces");
      } catch {
        if (ctl.signal.aborted) return;
      }
      if (!ctl.signal.aborted) timer = window.setTimeout(subscribe, 3000);
    }
    void subscribe();
    return () => {
      ctl.abort();
      clearTimeout(timer);
    };
  }, [id, url, refresh]);
  const { data, error } = useData(url, live.version, async (signal) => {
    const [schemas, views, records, pending] = await Promise.all([
      list(url + "/schemas", schema, signal),
      list(url + "/views", view, signal),
      list(url + "/records", row, signal),
      list(url + "/pending", fact, signal),
    ]);
    return {
      schemas: schemas.filter((s) => s.space_id === id),
      views: views.filter((v) => v.space_id === id),
      records,
      pending: pending.filter(
        (f) =>
          f.proposal || f.status === "pending" || f.status === "conflicted",
      ),
    };
  });
  if (!data) return <Load error={error} retry={live.refresh} />;
  const { schemas, views, records, pending } = data;
  const field = (f: Fact) =>
    schemas
      .filter((s) => s.version >= f.schema_version)
      .flatMap((s) => s.fields)
      .find((x) => x.id === f.field_id);
  const label = (f: Fact) => {
    const name = field(f)?.label ?? f.field_id;
    const row = records.find((r) => r.id === f.subject_id);
    const subject = row?.facts.find(
      (x) =>
        x.id !== f.id &&
        x.status !== "superseded" &&
        typeof x.value === "string" &&
        /^(学生|姓名|学生姓名|学生代号|学号|对象|名称)$/.test(
          field(x)?.label ?? "",
        ),
    );
    return subject && !name.includes(String(subject.value))
      ? String(subject.value) + " · " + name
      : name;
  };
  const facts = [
    ...new Map(
      [...records.flatMap((r) => r.facts), ...pending].map((f) => [f.id, f]),
    ).values(),
  ];
  const unresolved = facts.filter(
    (f) => !!f.proposal || ["pending", "conflicted"].includes(f.status),
  );
  const block = (v: (typeof views)[number], index: number) => (
    <Block
      key={v.id}
      definition={v}
      index={index}
      inspect={inspect}
      schemas={schemas}
      {...live}
    />
  );
  const metrics = views.filter((v) => v.type === "metric");
  const current = facts.find((f) => f.id === selected?.id);
  return (
    <>
      {write.error && <p role="alert">{write.error}</p>}
      {snapshot.data?.changes?.map((item) => (
        <section className="panel" key={item.id}>
          <h3>{item.description}</h3>
          <footer>
            <button
              disabled={write.busy}
              onClick={() => review(item.id, "reject")}
            >
              {tr("拒绝")}
            </button>
            <button
              className="primary"
              disabled={write.busy}
              onClick={() => review(item.id, "confirm")}
            >
              {tr("确认修改")}
            </button>
          </footer>
        </section>
      ))}
      {!!snapshot.data?.archived?.length && (
        <details>
          <summary>{tr("已归档")}</summary>
          {snapshot.data.archived.map((r) => (
            <p key={r.id}>
              {r.facts.map((f) => String(f.value)).join("　")}
              <button
                disabled={write.busy}
                onClick={() => review(r.id, "restore")}
              >
                {tr("恢复记录")}
              </button>
            </p>
          ))}
        </details>
      )}
      <div className="tabs">
        {(
          [
            ["空间概览", LayoutDashboard],
            ["数据视图", Layers3],
            ["信息与证据", NotebookText],
          ] as const
        ).map(([name, I]) => (
          <button
            key={name}
            aria-pressed={tab === name}
            onClick={() => {
              show(name);
              filter(false);
            }}
          >
            <I />
            {tr(name)}
          </button>
        ))}
      </div>
      {tab === "信息与证据" ? (
        <>
          <label className="check">
            <input
              type="checkbox"
              checked={pendingOnly}
              onChange={(e) => filter(e.target.checked)}
            />
            {tr("只看待处理信息")}
          </label>
          {pendingOnly && !unresolved.length ? (
            <p>
              {tr("没有待确认的信息。")}
              <button onClick={() => filter(false)}>
                {tr("查看全部记录")}
              </button>
            </p>
          ) : !facts.length ? (
            <section className="panel">
              <h2>{tr("暂无记录")}</h2>
              <p>
                {tr(
                  "向 AI 描述要跟踪的学习情况。记录保存后，可在这里核对事实、推断、计划和来源证据。",
                )}
              </p>
              <button className="outlined" onClick={ask}>
                {tr("向 AI 描述学习情况")}
              </button>
            </section>
          ) : (
            <Queue
              items={pendingOnly ? unresolved : facts}
              inspect={inspect}
              label={label}
            />
          )}
          {schemas.map((s) => (
            <details key={s.id + s.version}>
              <summary>
                {s.name} · v{s.version}
              </summary>
              {s.fields.map((f) => (
                <p key={f.id}>
                  {f.label} · {f.type} {f.required ? tr("必填") : ""}
                </p>
              ))}
            </details>
          ))}
        </>
      ) : !views.length && !pending.length ? (
        <p>{tr("空间里还没有视图。向 AI 描述你想跟踪的内容。")}</p>
      ) : (
        <>
          {!!metrics.length && (
            <div className="metrics">{metrics.map(block)}</div>
          )}
          <div
            className={
              "grid " +
              (tab !== "空间概览" || !views.some((v) => v.type === "chart")
                ? "single"
                : "")
            }
          >
            {views.filter((v) => v.type === "chart").map(block)}
            {tab === "空间概览" && (
              <Queue
                items={pending}
                inspect={inspect}
                label={label}
                all={() => {
                  show("信息与证据");
                  filter(true);
                }}
              />
            )}
            {views
              .filter((v) => !["chart", "metric"].includes(v.type))
              .map(block)}
          </div>
        </>
      )}
      {selected &&
        (current && current.revision !== selected.revision ? (
          <div role="alert">
            {tr("版本冲突，请重新打开最新记录。")}
            <button onClick={() => inspect(undefined)}>{tr("关闭")}</button>
          </div>
        ) : (
          <Review
            sessionId={sessionId}
            f={selected}
            label={label(selected)}
            field={field(selected)}
            close={() => inspect(undefined)}
            refresh={live.refresh}
          />
        ))}
    </>
  );
}
