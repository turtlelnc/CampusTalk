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

// ── CampusRelay 交棒（V0.5.0）──
export const step = z.object({
	id: z.string().min(1),
	label: z.string().min(1),
	kind: z.enum([
		"scan",
		"record",
		"count",
		"verify",
		"assign",
		"manual",
		"handover",
		"report",
		"review",
	]),
	role: z.string(),
	manualMinutes: z.number().nonnegative(),
	operations: z.int().nonnegative(),
	produces: z.string().optional(),
	needs: z.array(z.string()).default([]),
	control: z.boolean().default(false),
});
export type Step = z.infer<typeof step>;
export const ruleCheck: z.ZodType<RuleCheck> = z.discriminatedUnion("op", [
	z.object({ op: z.literal("count_equal"), key: z.string(), equals: z.int() }),
	z.object({ op: z.literal("set_equal"), key: z.string(), set: z.array(z.string()) }),
	z.object({ op: z.literal("required"), key: z.string() }),
	z.object({
		op: z.literal("window"),
		key: z.string(),
		before: z.iso.datetime().optional(),
		after: z.iso.datetime().optional(),
	}),
	z.object({ op: z.literal("order"), a: z.string(), b: z.string() }),
	z.object({ op: z.literal("role_separation"), a: z.string(), b: z.string() }),
	z.object({ op: z.literal("manual"), key: z.string() }),
	z.object({ op: z.literal("and"), items: z.array(z.lazy(() => ruleCheck)) }),
	z.object({ op: z.literal("or"), items: z.array(z.lazy(() => ruleCheck)) }),
	z.object({ op: z.literal("not"), item: z.lazy(() => ruleCheck) }),
]);
export type RuleCheck = { op: string } & Record<string, unknown>;
export const observationPolicy = z.enum(["scans", "scans+count", "scans+physical"]);
export const ruleSchema = z.object({
	title: z.string(),
	template: z.string(),
	version: z.int().positive(),
	goal: z.string(),
	policy: observationPolicy,
	steps: z.array(step),
	dependencies: z.array(z.tuple([z.string(), z.string()])).default([]),
	exceptions: z.array(z.string()).default([]),
	checks: z.array(ruleCheck).default([]),
});
export type Rule = z.infer<typeof ruleSchema>;
export const scenarioSchema = z.object({
	id: z.string(),
	scans: z.array(z.string()),
	physical: z.array(z.string()),
	verify: z.array(z.string()).nullable(),
	actors: z.record(z.string(), z.string()).optional(),
	at: z.record(z.string(), z.iso.datetime()).optional(),
	truth: z.boolean(),
});
export type Scenario = z.infer<typeof scenarioSchema>;

export const classInput = z.object({
	name: label,
	grade: z.string().max(40).optional(),
	timezone: z.string().max(64).default("Asia/Shanghai"),
});
export const classUpdate = classInput.omit({ timezone: true }).partial().extend({
	timezone: z.string().max(64).optional(),
});
export const memberInput = z.object({
	username: id,
	role: z.enum(["HOMEROOM", "SUBJECT_TEACHER", "REP", "MONITOR", "MEMBER"]),
	label: label.optional(),
	untilAt: z.iso.datetime().optional(),
});
export const memberUpdate = z.object({
	role: memberInput.shape.role.optional(),
	active: z.boolean().optional(),
	label: label.optional(),
});
// Check raw expressions iteratively before entering the recursive Zod parser.
// Keep the persisted shape readable for older installations.
export const ruleInput = z.preprocess((raw, ctx) => {
	if (!raw || typeof raw !== "object" || !("checks" in raw) || !Array.isArray(raw.checks)) return raw;
	const stack: [unknown, number][] = raw.checks.map((item:unknown) => [item, 1]);
	let count = 0, setSize = 0;
	while (stack.length) {
		const [node,depth] = stack.pop()!;
		if (!node || typeof node !== "object") continue;
		if ("set" in node && Array.isArray(node.set)) setSize += node.set.length;
		if (++count > 128 || depth > 12 || setSize > 256) {
			ctx.addIssue({code:"custom",message:"RULE_COMPLEXITY_LIMIT"});
			return z.NEVER;
		}
		if ("item" in node) stack.push([node.item, depth + 1]);
		if ("items" in node && Array.isArray(node.items)) {
			for (const inner of node.items) stack.push([inner, depth + 1]);
		}
	}
	return raw;
}, ruleSchema.extend({steps:z.array(step).max(128)})).describe("Up to 128 check nodes, depth 12 and 256 set elements across all checks");
const targets = z.array(z.string().min(1).max(100)).max(64)
	.refine(items=>new Set(items).size===items.length, "Duplicate target");
export const ruleSave = z.object({
	client_request_id: id.optional(),
	expected_version: z.int().nonnegative().optional(),
	template: id,
	rule: ruleInput,
	status: z.enum(["draft", "active"]).optional(),
});
export const verifyInput = z.object({
	rule: ruleInput,
	set: z.enum(["first169", "all181"]).optional(),
	targetItems: targets.optional(),
	customScenarios: z.array(scenarioSchema).max(400).optional(),
});
export const recurrence = z.object({
	every: z.enum(["day", "week", "month"]),
	interval: z.int().min(1).max(60).default(1),
	until: z.iso.datetime().optional(),
});
export const taskCreate = z.object({
	client_request_id: id.optional(),
	template: id,
	title: label.optional(),
	notes: z.string().max(2000).optional(),
	assigneeId: id.optional(),
	dueAt: z.iso.datetime().optional(),
	recurrence: recurrence.optional(),
	evidence: z.array(z.object({})).optional(),
	rotation: z.array(id).max(64).optional(),
	targetItems: targets.optional(),
});
export const evidenceInput = z.object({
	note: z.string().max(2000).optional(),
	count: z.number().optional(),
	items: z.array(z.string()).max(100).optional(),
});
export const taskAction = z.object({
	expected_revision: rev.optional(),
	action: z.enum([
		"assign",
		"reassign",
		"start",
		"submit_evidence",
		"verify",
		"request_help",
		"report_issue",
		"handover",
		"rotate",
		"cancel",
	]),
	assigneeId: id.optional(),
	pass: z.boolean().optional(),
	evidence: evidenceInput.optional(),
	note: z.string().max(2000).optional(),
});
export const proposalCreate = z.object({
	expected_version: z.int().nonnegative().optional(),
	client_request_id: id.optional(),
	template: id,
	title: label,
	candidate: ruleInput,
	expectedBenefit: z.object({}).passthrough().optional(),
	risk: z.object({}).passthrough().optional(),
	evidenceRequirements: z.object({}).passthrough().optional(),
	rollback: z.object({}).passthrough().optional(),
	targetItems: targets.optional(),
});
export const proposalTransition = z.object({
	expected_revision: rev.optional(),
	status: z.enum([
		"pending_approval",
		"trial",
		"pending_settlement",
		"adopted",
		"rejected",
		"paused",
		"superseded",
	]),
});
export const trialCreate = z.object({
	client_request_id: id.optional(),
	groupLabel: label,
	memberIds: z.array(z.string()).min(1).max(40),
	status: z.enum(["assigned", "running"]).optional(),
});
export const effortInput = z.object({
	person: z.string().min(1),
	start: z.number().nonnegative(),
	end: z.number().nonnegative(),
	role: z.string().optional(),
	kind: z.string().optional(),
});
export const trialComplete = z.object({
	efforts: z.array(effortInput).max(200),
	original: z.array(effortInput).max(200).optional(),
	observations: z.array(z.object({}).passthrough()).max(100).optional(),
	independent: z
		.object({
			valid: z.boolean().optional(),
			helpRequested: z.boolean().optional(),
			helpNote: z.string().max(2000).optional(),
			teacherInvolvement: z.boolean().optional(),
			substitutions: z.array(z.string()).max(40).optional(),
		})
		.optional(),
});
export const pointsSettle = z.object({
	kind: z.enum(["duty", "improvement", "verification", "public"]),
	recipientType: z.enum(["person", "group", "class"]),
	recipientId: z.string().min(1).max(100),
	taskId: id.optional(),
	trialId: id.optional(),
	eventRef: z.string().max(100).optional(),
	ruleVersion: z.string().max(100).optional(),
	proposalId: id.optional(),
	points: z.int().min(-1000).max(1000).optional(),
	reason: z.string().trim().min(1).max(4000),
	evidence: z.object({}).passthrough().optional(),
});
export const pointsReview = z.object({
	approve: z.boolean(),
});
export const appealCreate = z.object({
	reason: z.string().trim().min(1).max(4000),
});
export const appealDecide = z.object({
	decision: z.enum(["upheld", "rejected"]),
	reason: z.string().trim().min(1).max(4000),
});
export const counterExampleInput = z.object({
	classId: id.optional(),
	template: id,
	version: z.int().positive().optional(),
	title: label,
	spec: scenarioSchema,
	expected: z.enum(["pass", "fail", "needs_evidence"]),
	source: z.enum(["synthetic", "reported", "regression"]).optional(),
});

// 在各自 schema 定义之后注册 relay 输入，避免 TDZ。
Object.assign(inputs, {
	classes: classInput,
	"classes/{id}": classUpdate,
	"classes/{id}/members/{memberId}": memberUpdate,
	"classes/{id}/members": memberInput,
	"classes/{id}/rules": ruleSave,
	"relay/verify": verifyInput,
	"relay/counter-examples": counterExampleInput,
	"classes/{id}/tasks": taskCreate,
	"classes/{id}/tasks/{taskId}/actions": taskAction,
	"classes/{id}/proposals": proposalCreate,
	"classes/{id}/proposals/{proposalId}/transition": proposalTransition,
	"classes/{id}/proposals/{proposalId}/trials": trialCreate,
	"classes/{id}/proposals/{proposalId}/trials/{trialId}/complete": trialComplete,
	"classes/{id}/points/settle": pointsSettle,
	"classes/{id}/points/{entryId}/review": pointsReview,
	"classes/{id}/points/{entryId}/appeal": appealCreate,
	"classes/{id}/points/appeals/{appealId}/decide": appealDecide,
});
