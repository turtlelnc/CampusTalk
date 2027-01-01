import { tr } from "./i18n";
import { z } from "zod";
export const id = z
  .string()
  .min(1)
  .max(512)
  .refine(
    (x) => ![".", "..", "__proto__", "constructor", "prototype"].includes(x),
  );
const rev = z.int().nonnegative();
export const scalar = z.union([z.string(), z.number(), z.boolean(), z.null()]);
export type Value = z.infer<typeof scalar>;
export const named = z.object({ id, name: z.string() });
export const session = z.object({
  id,
  title: z.string(),
  revision: rev.optional(),
});
export const message = z.object({
  task_id: id.optional(),
  id,
  content: z.string(),
  role: z.enum(["user", "assistant"]),
});
export const model = named.extend({
  configured: z.boolean().default(true),
  personal: z.boolean().optional(),
  shared: z.boolean().optional(),
  grant_revision: z.number().optional(),
  provider: id.optional(),
  model: z.string().optional(),
  baseURL: z.string().optional(),
  revision: rev.optional(),
  capabilities: z.object({ toolCalling: z.boolean() }).optional(),
  reasoning_efforts: z.array(z.string()).default([]),
});
export const integration = named.extend({
  reason: z.string().optional(),
  status: z.string(),
});
export const states = {
  get queued() {
    return tr("排队中");
  },
  get running() {
    return tr("执行中");
  },
  get awaiting_approval() {
    return tr("等待审批");
  },
  get waiting_approval() {
    return tr("等待审批");
  },
  get waiting_input() {
    return tr("等待补充");
  },
  get cancelling() {
    return tr("停止中");
  },
  get completed() {
    return tr("已完成");
  },
  get failed() {
    return tr("失败");
  },
  get cancelled() {
    return tr("已停止");
  },
  get interrupted() {
    return tr("意外中断");
  },
};
export const status = z.enum(statesKeys());
function statesKeys() {
  return Object.keys(states) as (keyof typeof states)[];
}
export const approval = z.object({
  approval_id: id,
  operation: z.object({
    tool_id: id,
    summary: z.string(),
    arguments: z.record(z.string(), z.unknown()),
  }),
  operation_hash: id,
  expires_at: z.iso.datetime(),
});
export const clarification = z.object({
  clarification_id: id,
  question: z.string(),
});
export const task = z.object({
  summary: z.string().optional(),
  model_id: id.optional(),
  started: z.string().optional(),
  finished: z.string().optional(),
  steps: z
    .array(z.object({ name: z.string(), event: z.string(), at: z.string() }))
    .optional(),
  receipt: z
    .object({
      id: z.string().optional(),
      submissionId: z.string().optional(),
      recognized: z.boolean().optional(),
    })
    .optional(),
  id,
  session_id: id.optional(),
  status,
  last_seq: rev.optional(),
  artifacts: z
    .array(
      z.object({
        id,
        title: z.string(),
        type: z.string(),
        data: z.unknown(),
        sources: z
          .array(z.object({ system: z.string(), queriedAt: z.string() }))
          .optional(),
      }),
    )
    .optional(),
  clarification: clarification.optional(),
  result: z.unknown().optional(),
  error: z.unknown().optional(),
});
export type Task = z.infer<typeof task>;
// Old, model-generated column captions sometimes contained stale review state.
const caption = z.string().transform(
  (text) =>
    text
      .replace(
        /[,，、]\s*[待未已](?:复核|核实|核对|确认|审核|核查)(?=[）)]$)/,
        "",
      )
      .replace(/[（(](?:[待未已](?:核实|核对|确认|审核|复核|核查))[）)]$/, "")
      .trim() || text,
);
export const field = z.object({
  id,
  key: id,
  label: caption,
  type: z.enum([
    "string",
    "integer",
    "number",
    "boolean",
    "date",
    "datetime",
    "enum",
    "reference",
  ]),
  required: z.boolean(),
  options: z.array(z.string()).optional(),
});
export type Field = z.infer<typeof field>;
export const schema = named.extend({
  space_id: id,
  version: rev,
  fields: z
    .array(field)
    .refine((fs) => new Set(fs.map((f) => f.id)).size === fs.length),
});
export const kinds = {
  get fact() {
    return tr("事实");
  },
  get inference() {
    return tr("AI 推断");
  },
  get plan() {
    return tr("计划");
  },
};
export const statuses = {
  get confirmed() {
    return tr("已确认");
  },
  get pending() {
    return tr("待确认");
  },
  get conflicted() {
    return tr("有冲突");
  },
  get superseded() {
    return tr("已取代");
  },
};
const evidence = z.object({
  source_type: id,
  source_id: id,
  reason: z.string().optional(),
  quote: z.string().optional(),
  at: z.string().optional(),
});
export const fact = z.object({
  proposal: z.object({ value: scalar, evidence }).optional(),
  id,
  subject_id: id,
  field_id: id,
  value: scalar,
  kind: z.enum(["fact", "inference", "plan"]),
  status: z.enum(["confirmed", "pending", "conflicted", "superseded"]),
  schema_version: rev,
  revision: rev,
  dependencies: z.array(id),
  evidence: z.array(evidence),
});
export type Fact = z.infer<typeof fact>;
export const view = z.object({
  id,
  space_id: id,
  type: z.string().min(1),
  title: z.string(),
  schema_id: id,
  schema_version: rev,
  revision: rev,
  columns: z
    .array(
      z.object({
        field_id: id,
        label: caption,
        unit: z.string().optional(),
      }),
    )
    .default([]),
  actions: z
    .array(z.object({ id, label: z.string(), requires_approval: z.boolean() }))
    .default([]),
  chart_type: z.enum(["line", "bar", "pie"]).optional(),
  unit: z.string().optional(),
});
export type View = z.infer<typeof view>;
export const row = z.object({
  id,
  values: z.record(id, scalar),
  facts: z.array(fact).default([]),
});
export type Row = z.infer<typeof row>;
export function valid(f: Field, v: Value) {
  if (v === null || v === "") return !f.required;
  switch (f.type) {
    case "boolean":
      return typeof v === "boolean";
    case "number":
      return typeof v === "number" && Number.isFinite(v);
    case "integer":
      return Number.isSafeInteger(v);
    case "enum":
      return typeof v === "string" && !!f.options?.includes(v);
    case "date":
      return z.iso.date().safeParse(v).success;
    case "datetime":
      return z.iso.datetime({ offset: true }).safeParse(v).success;
    default:
      return typeof v === "string" && !!v.trim();
  }
}
