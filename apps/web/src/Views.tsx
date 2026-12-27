import { clientId } from "./api";
import { useState, useRef, type ComponentType } from "react";
import Markdown from "react-markdown";
import { z } from "zod";
import {
  ChartNoAxesCombined,
  Table2,
  SquarePen,
  BookOpen,
  Target,
  CalendarDays,
  Activity,
} from "lucide-react";
import {
  id,
  valid,
  view,
  row,
  schema,
  status,
  states,
  type Row,
  type View,
  type Field,
  type Fact,
} from "./protocol";
import { key, list, request, GatewayError } from "./api";
import { Load, useData, useWrite } from "./hooks";
import { Fields, Modal } from "./Editor";
import { Chart } from "./Chart";
import { Badge } from "./Review";
export type Props = {
  view: View;
  rows: Row[];
  fields: Field[];
  refresh: () => void;
  inspect: (f: Fact) => void;
  index: number;
  track: (id: string) => void;
};
const display = (v: unknown) =>
  v == null ? "—" : typeof v === "boolean" ? (v ? "是" : "否") : String(v);
function Metric({ rows, view, index }: Props) {
  const v = rows[0].values[view.columns[0]?.field_id];
  const Icon = [BookOpen, Target, CalendarDays, Activity][index % 4];
  return (
    <div className="metric">
      <span className="symbol">
        <Icon />
      </span>
      <div>
        {view.title}
        <strong>
          {typeof v === "number" ? v : "—"}
          <small>{view.unit}</small>
        </strong>
      </div>
    </div>
  );
}
function Action({
  p,
  r,
  action,
}: {
  p: Props;
  r?: Row;
  action: View["actions"][number];
}) {
  const [open, set] = useState(false);
  const last = useRef({ payload: "", client: "" });
  const { busy, error, run } = useWrite(p.refresh);
  const { view, fields } = p;
  const label = action.label + (action.requires_approval ? " · 需审批" : "");
  const form = (
    <>
      <Fields
        fields={fields}
        initial={Object.fromEntries(
          fields.map((f) => [
            f.id,
            r?.values[f.id] ??
              r?.facts.find(
                (item) =>
                  item.field_id === f.id && item.status !== "superseded",
              )?.value ??
              null,
          ]),
        )}
        label={label}
        busy={busy}
        submit={(values) =>
          run(async () => {
            const args = Object.fromEntries(
              Object.entries(values).filter(
                ([key, val]) =>
                  val !== null &&
                  (action.id !== "edit_record" || r?.values[key] !== val),
              ),
            );
            if (!Object.keys(args).length)
              throw new GatewayError(422, "请填写需要保存的内容。");
            const payload = JSON.stringify(args);
            if (last.current.payload !== payload)
              last.current = { payload, client: clientId() };
            const result = await request(
              "/views/" + key(view.id) + "/actions",
              z.object({ task_id: id.optional() }),
              {
                action_id: action.id,
                client_action_id: last.current.client,
                expected_revision: view.revision,
                record_id: r?.id,
                arguments: args,
              },
            );
            if (result.task_id) p.track(result.task_id);
            last.current.payload = "";
            set(false);
          })
        }
      />
      {error && <p role="alert">{error}</p>}
    </>
  );
  if (
    action.id === "edit_record" &&
    r?.facts.some((x) => x.status === "pending" || x.status === "conflicted")
  )
    return <small>请先逐项审核</small>;
  if (view.type === "form") return form;
  return (
    <>
      <button onClick={() => set(true)} aria-label={label}>
        <SquarePen />
        {label}
      </button>
      {open && (
        <Modal title={label} close={() => set(false)}>
          {form}
        </Modal>
      )}
    </>
  );
}
function Table(p: Props) {
  const { view: v, rows } = p;
  return (
    <div className="scroll">
      {v.actions
        .filter((a) => a.id === "create_record")
        .map((a) => (
          <Action key={a.id} p={p} action={a} />
        ))}
      <table>
        <thead>
          <tr>
            {v.columns.map((c) => (
              <th key={c.field_id}>{c.label}</th>
            ))}
            {!!v.actions.length && <th>操作</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              {v.columns.map((c) => {
                const f = r.facts.find(
                    (item) =>
                      item.field_id === c.field_id &&
                      item.status !== "superseded",
                  ),
                  value = r.values[c.field_id] ?? f?.value;
                return (
                  <td key={c.field_id}>
                    {typeof value === "number" &&
                    c.unit === "%" &&
                    value >= 0 &&
                    value <= 100 ? (
                      <>
                        <meter value={value} max={100} />
                        {value}%
                      </>
                    ) : (
                      display(value)
                    )}
                    {f && (
                      <button className="inline" onClick={() => p.inspect(f)}>
                        <Badge fact={f} />
                      </button>
                    )}
                  </td>
                );
              })}
              {!!v.actions.length && (
                <td>
                  {v.actions.map((a) =>
                    a.id === "create_record" ? null : (
                      <Action key={a.id} p={p} r={r} action={a} />
                    ),
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
function Items({ view: v, rows }: Props) {
  return (
    <ul className={v.type}>
      {rows.map((r) => (
        <li key={r.id}>
          {v.columns.map((c) => {
            const value = r.values[c.field_id],
              s = status.safeParse(value);
            if (v.type === "text")
              return (
                <Markdown
                  key={c.field_id}
                  skipHtml
                  allowedElements={[
                    "p",
                    "em",
                    "strong",
                    "code",
                    "pre",
                    "ul",
                    "ol",
                    "li",
                    "blockquote",
                    "h2",
                    "h3",
                    "br",
                  ]}
                  unwrapDisallowed
                >
                  {display(value)}
                </Markdown>
              );
            return (
              <span key={c.field_id}>
                {c.label}{" "}
                {v.type === "task_progress" && s.success
                  ? states[s.data]
                  : display(value)}
                　
              </span>
            );
          })}
        </li>
      ))}
    </ul>
  );
}
export const registry = new Map<string, ComponentType<Props>>([
  ["metric", Metric],
  ["chart", Chart],
  ["table", Table],
  ["list", Items],
  ["timeline", Items],
  ["text", Items],
  ["task_progress", Items],
  [
    "form",
    (p) =>
      p.view.actions.length ? (
        p.view.actions.map((a) => (
          <Action key={a.id} p={p} action={a} r={p.rows[0]} />
        ))
      ) : (
        <p>没有可提交的操作</p>
      ),
  ],
]);
export function resolve(v: View, schemas: z.infer<typeof schema>[]) {
  const s = schemas.find(
    (s) =>
      s.id === v.schema_id &&
      s.version === v.schema_version &&
      s.space_id === v.space_id,
  );
  if (!s || !registry.has(v.type)) return;
  const fields = v.columns.map((c) =>
    s.fields.find((f) => f.id === c.field_id),
  );
  if (
    !fields.length ||
    !fields.every((f): f is Field => !!f) ||
    new Set(fields).size !== fields.length
  )
    return;
  return fields;
}
export function Block({
  definition,
  schemas,
  version,
  ...rest
}: Omit<Props, "fields" | "rows" | "view"> & {
  definition: View;
  schemas: z.infer<typeof schema>[];
  version: number;
}) {
  const url = "/views/" + key(definition.id);
  const { data, error } = useData(
    url + ":" + definition.revision,
    version,
    async (signal) => {
      if (!registry.has(definition.type)) return null;
      const v = await request(url, view, undefined, "GET", signal);
      const fields = resolve(v, schemas);
      if (
        !fields ||
        v.space_id !== definition.space_id ||
        v.id !== definition.id ||
        v.type !== definition.type ||
        v.revision !== definition.revision
      )
        return null;
      const rows = await list(url + "/data", row, signal);
      if (
        !rows.every(
          (r) =>
            fields.every((f) => {
              const value = r.values[f.id];
              if (value != null) return valid(f, value);
              const item = r.facts.find((x) => x.field_id === f.id);
              return item
                ? item.status === "superseded" ||
                    (item.status !== "confirmed" && valid(f, item.value))
                : !f.required;
            }) && r.facts.every((f) => f.subject_id === r.id),
        )
      )
        return null;
      return { v, fields, rows };
    },
  );
  const C = registry.get(definition.type);
  const metric = definition.type === "metric";
  const [revision, remember] = useState(definition.revision);
  return (
    <section
      className={
        metric
          ? "stat"
          : "panel " + (definition.type === "chart" ? "chart" : "wide")
      }
    >
      {!metric && (
        <h2>
          {definition.type === "chart" ? <ChartNoAxesCombined /> : <Table2 />}
          {definition.title}
        </h2>
      )}
      {definition.revision !== revision && (
        <div role="status">
          视图已更新至修订 {definition.revision}，请核对最新数据。
          <button onClick={() => remember(definition.revision)}>知道了</button>
        </div>
      )}
      <Load error={error} retry={rest.refresh}>
        {!C || data === null ? (
          <p>暂不支持此视图或结构版本</p>
        ) : data ? (
          data.rows.length ||
          definition.type === "form" ||
          definition.type === "table" ? (
            <C
              key={data.v.revision}
              {...rest}
              view={data.v}
              fields={data.fields}
              rows={data.rows}
            />
          ) : (
            <p>暂无数据</p>
          )
        ) : undefined}
      </Load>
    </section>
  );
}
