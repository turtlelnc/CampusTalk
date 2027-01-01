import { z } from "zod";
export const id = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/),
	label = z
		.string()
		.trim()
		.min(1)
		.max(120)
		.regex(/^[^<>]+$/),
	rev = z.int().positive(),
	o = z.strictObject;
export const numbers = z
	.array(rev)
	.min(1)
	.max(50)
	.refine((x) => new Set(x).size === x.length);
export const field = o({
	id,
	key: id,
	label,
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
	options: z.array(label).min(1).optional(),
});
export const schema = o({
	name: label,
	description: label.optional(),
	fields: z.array(field).min(1).max(64),
});
export const view = o({
	title: label,
	type: z.enum([
		"text",
		"table",
		"chart",
		"form",
		"metric",
		"list",
		"timeline",
		"task_progress",
	]),
	schema_id: id,
	columns: z
		.array(o({ field_id: id, label }))
		.min(1)
		.max(64),
});
export const value = z.union([z.string().max(2000), z.number(), z.boolean()]);
export const action = o({
	action_id: z.enum(["create_record", "edit_record"]),
	client_action_id: id,
	expected_revision: rev,
	record_id: id.optional(),
	arguments: z.record(id, value),
	kind: z.enum(["fact", "inference", "plan"]).optional(),
	dependencies: z.array(id).max(32).optional(),
});
export const resolve = o({
	decision: z.enum(["confirm", "reject", "correct", "undo"]),
	related: z
		.array(o({ id, expected_revision: rev }))
		.max(63)
		.optional(),
	expected_revision: rev,
	value: value.optional(),
	reason: label.optional(),
});
export const message = o({
	space_id: id.optional(),
	content: z.string().trim().min(1).max(8000),
	client_message_id: id,
	model_id: id,
	attachments: z.array(id).max(5).optional(),
	reasoning_effort: z.null().optional(),
});
export const decision = o({
	decision: z.enum(["approve", "reject"]),
	operation_hash: z.string().regex(/^sha256:[a-f0-9]{64}$/),
});
export const edit = o({
	expected_revision: rev,
	numbers,
	title: label.max(80),
});
export const status = z.enum([
	"queued",
	"running",
	"awaiting_approval",
	"waiting_approval",
	"waiting_input",
	"cancelling",
	"completed",
	"failed",
	"cancelled",
	"interrupted",
]);
export const event = o({
	taskId: id,
	task_id: id,
	eventId: z.string(),
	seq: rev,
	timestamp: z.iso.datetime(),
	type: z.enum([
		"task.status",
		"message.delta",
		"message.completed",
		"plan.updated",
		"tool.started",
		"tool.completed",
		"tool.failed",
		"artifact.upsert",
		"approval.required",
		"approval.resolved",
		"clarification.required",
		"schema.updated",
		"facts.updated",
		"view.updated",
		"task.completed",
		"task.failed",
		"task.cancelled",
		"task.interrupted",
	]),
	payload: z.record(z.string(), z.unknown()),
});
export const source = o({
	system: z.enum(["MSH", "MC"]),
	object: z.string(),
	queriedAt: z.iso.datetime(),
	scope: id,
	revision: z.string(),
});
const base = o({ id, title: label, version: rev, sources: z.array(source) });
export const artifact = z.discriminatedUnion("type", [
	base.extend({ type: z.literal("text"), data: o({ text: z.string() }) }),
	base.extend({
		type: z.literal("table"),
		data: o({ columns: z.array(label), rows: z.array(z.array(value)) }),
	}),
	base.extend({
		type: z.literal("chart"),
		data: o({
			chartType: z.enum(["line", "bar", "pie"]),
			categories: z.array(label),
			series: z.array(o({ name: label, values: z.array(z.number()) })),
		}),
	}),
	base.extend({
		type: z.literal("report"),
		data: o({ sections: z.array(o({ heading: label, body: z.string() })) }),
	}),
	base.extend({
		type: z.literal("draft"),
		data: o({ title: label, numbers, assignmentId: id, classId: id }),
	}),
	base.extend({
		type: z.literal("approval"),
		data: o({
			approval_id: id,
			operation_hash: z.string(),
			expires_at: z.iso.datetime(),
		}),
	}),
	base.extend({ type: z.literal("source"), data: source }),
]);
export type Artifact = z.infer<typeof artifact>;
export type TaskEvent = z.infer<typeof event>;
export const login = o({ username: id, password: z.string().min(1).max(256) });
export const titleBody = o({ title: label }),
	rename = titleBody.extend({ expected_revision: rev });
export const answer = z.union([
	o({ answer: message.shape.content }),
	o({
		content: message.shape.content,
		client_message_id: id,
	}),
]);
export const account = login.extend({ password: z.string().min(12).max(256) });
export const register = z.discriminatedUnion("kind", [
	account.extend({ kind: z.literal("school"), schoolName: label }),
	account.extend({ kind: z.literal("teacher") }),
]);
export const binding = o({
	code: z
		.string()
		.trim()
		.toUpperCase()
		.regex(/^[A-F0-9]{16}$/),
});
export const modelRevision = o({ expected_revision: rev });
export const sharing = modelRevision.extend({
	enable: z.boolean(),
	grant_revision: z.int().nonnegative(),
});
export const modelInput = o({
	id: id.optional(),
	expected_revision: rev.optional(),
	provider: z.enum(["openai", "deepseek", "qwen", "compatible"]),
	baseURL: z.url(),
	model: z
		.string()
		.trim()
		.min(1)
		.max(191)
		.regex(/^[^\s<>]+$/),
	apiKey: z
		.string()
		.trim()
		.min(1)
		.max(2048)
		.regex(/^[!-~]+$/)
		.optional(),
	toolCalling: z.boolean(),
});
export const spaceChange = z.discriminatedUnion("type", [
	o({
		type: z.literal("archive"),
		id,
		record_id: id,
		record_revision: rev,
		description: label,
	}),
	o({
		type: z.literal("column"),
		id,
		schema_id: id,
		schema_version: rev,
		field: field.extend({ required: z.literal(false) }),
		description: label,
	}),
]);
export const reviewChange = o({
	expected_revision: rev,
	id,
	decision: z.enum(["confirm", "reject", "restore"]),
});
export const scopeName = z.enum(["members", "profile", "connectors"]);
export const connectorKind = z.enum([
	"Feishu",
	"DingTalk",
	"Notion",
	"REST",
	"GraphQL",
	"CSV",
	"iCalendar",
]);
export const extension = o({
	name: z.string().trim().min(1).max(64),
	prompt: z.string().trim().min(1).max(1800),
	enabled: z.boolean(),
});
export const officialIndex = "https://github.com/turtlelnc/CampusTalk-Plugin";
export const preferences = o({
	history: z.boolean().optional(),
	enabled: z.boolean(),
	memories: z.array(z.string().trim().min(1).max(400)).max(40),
	sources: z.array(z.url().max(400)).max(12),
	plugins: z.array(extension).max(24),
	budget: z.number().int().min(1).max(16),
});
export const schoolChange = z.discriminatedUnion("op", [
	o({ op: z.literal("rename"), name: z.string().trim().min(1).max(80) }),
	o({ op: z.literal("member"), username: id, active: z.boolean() }),
	o({
		op: z.literal("connect"),
		kind: connectorKind,
		url: z.string().max(400),
	}),
	o({ op: z.literal("disconnect"), kind: connectorKind }),
]);
export const traceAction = o({
	revision: z.number().int().nonnegative(),
	action: z.discriminatedUnion("op", [
		...schoolChange.options,
		o({
			op: z.literal("grant"),
			username: id,
			scopes: z.array(scopeName).max(3),
		}),
		o({ op: z.literal("preferences"), value: preferences }),
		o({
			op: z.literal("confirm"),
			proposal: id,
			accept: z.boolean(),
			token: z
				.string()
				.trim()
				.min(1)
				.max(4096)
				.regex(/^[!-~]+$/)
				.optional(),
		}),
		o({
			op: z.literal("credential"),
			kind: connectorKind,
			url: z.string().max(400),
			token: z
				.string()
				.trim()
				.min(1)
				.max(4096)
				.regex(/^[!-~]+$/),
		}),
	]),
});
export const traceView = o({
	personal: preferences,
	revision: z.number(),
	schoolRevision: z.number(),
	school: z.string(),
	superAdmin: z.boolean(),
	scopes: z.array(scopeName),
	members: z.array(
		o({
			username: z.string(),
			active: z.boolean(),
			scopes: z.array(scopeName),
		}),
	),
	connectors: z.array(o({ kind: connectorKind, url: z.string() })),
	proposals: z.array(o({ id, action: schoolChange, revision: z.number() })),
});
export const inputs: Record<string, z.ZodType> = {
	"auth/login": login,
	models: modelInput,
	"trace/action": traceAction,
	"trace/catalog": o({ source: z.url().max(400) }),
	"trace/read": o({ kind: connectorKind }),
	"models/{id}/test": o({}),
	"models/{id}/share": sharing,
	"models/{id}/remove": modelRevision,
	"auth/register": register,
	"school/teachers": account,
	"workbenches/{id}": o({}),
	"school/imports/{id}/confirm": o({ confirm: z.literal(true) }),
	"school/invite": o({}),
	"school/bind": binding,
	sessions: titleBody,
	"sessions/{id}": rename,
	tasks: message,
	"sessions/{id}/messages": message,
	"tasks/{id}/messages": message,
	"tasks/{id}/drafts/{draftId}": edit,
	"approvals/{id}": decision,
	"approvals/{id}/decision": decision,
	"clarifications/{id}/answer": answer,
	spaces: titleBody,
	"spaces/{id}/schemas": schema,
	"spaces/{id}/review": reviewChange,
	"schemas/{id}": schema.extend({ expected_revision: rev }),
	"spaces/{id}/views": view,
	"views/{id}": view.extend({ expected_revision: rev }),
	"views/{id}/actions": action,
	"facts/{id}/resolve": resolve,
};
export const task = z.object({
	id,
	session_id: id,
	status,
	last_seq: z.int().nonnegative(),
	runtime_status: status,
	model_id: id,
	revision: rev,
	artifacts: z.array(artifact),
	summary: z.string().optional(),
	started: z.iso.datetime().optional(),
	finished: z.iso.datetime().optional(),
	steps: z
		.array(o({ name: id, event: z.string(), at: z.iso.datetime() }))
		.optional(),
});
export const accepted = o({
	message_id: id,
	task_id: id,
	status: z.literal("queued"),
});
export const evidence = o({
	source_type: id,
	source_id: id,
	reason: label.optional(),
	scope: z.string().optional(),
	subject: id.optional(),
	path: z.string().optional(),
	version: z.string().optional(),
	at: z.iso.datetime().optional(),
	quote: z.string().optional(),
});
export const fact = o({
	proposal: o({ value, evidence }).optional(),
	id,
	subject_id: id,
	field_id: id,
	value,
	kind: z.enum(["fact", "inference", "plan"]),
	status: z.enum(["confirmed", "pending", "conflicted", "superseded"]),
	schema_version: rev,
	revision: rev,
	dependencies: z.array(id),
	evidence: z.array(evidence),
});
