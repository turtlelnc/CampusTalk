import { readFileSync, writeFileSync } from "node:fs";
import { stringify } from "yaml";
import { z } from "zod";
import * as c from "./shared.js";
import {
	twinInputs,
	twinResponses,
	twinQueries,
	twinGets,
} from "../../../packages/contracts/src/twin.js";
import {
	learningInputs,
	learningResponses,
	learningQueries,
	learningGets,
} from "../../../packages/contracts/src/learning.js";
import {economyInputs,economyQueries,economyResponses,economyGets} from "../../../packages/contracts/src/economy.js";
const allInputs: Record<string, z.ZodType> = {
	...c.inputs,
	...learningInputs,
	...twinInputs,
	...economyInputs,
};
// OpenAPI resolves references at the document root. Hoist Zod's recursive
// definitions into components before embedding any schema inside a response.
const definitions: Record<string, unknown> = {};
const json = (x: z.ZodType) => {
	const { $schema: _, $defs, ...data } = z.toJSONSchema(x);
	if (!$defs) return data;
	const names = new Map<string, string>();
	for (const key of Object.keys($defs))
		names.set(
			"#/$defs/" + key,
			"Recursive" + (Object.keys(definitions).length + names.size + 1),
		);
	function rewrite(value: unknown): unknown {
		if (Array.isArray(value)) return value.map(rewrite);
		if (!value || typeof value !== "object") return value;
		return Object.fromEntries(
			Object.entries(value).map(([k, v]) => [
				k,
				k === "$ref" && names.has(v)
					? "#/components/schemas/" + names.get(v)
					: rewrite(v),
			]),
		);
	}
	for (const [k, schema] of Object.entries($defs))
		definitions[names.get("#/$defs/" + k)!] = rewrite(schema);
	return Object.fromEntries(
		Object.entries(data).map(([k, v]) => [k, rewrite(v)]),
	);
};
const obj = { type: "object" },
	str = { type: "string" },
	ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const wrap = (data: object) => ({
	type: "object",
	required: ["ok", "request_id", "requestId", "data"],
	properties: { ok: { const: true }, request_id: str, requestId: str, data },
});
const media = (schema: object) => ({ "application/json": { schema } });
const paths: Record<string, Record<string, unknown>> = {};
const lists =
	"sessions sessions/{id}/messages tasks tasks/{id}/approvals models integrations tools spaces spaces/{id}/schemas spaces/{id}/records spaces/{id}/views spaces/{id}/pending views/{id}/data facts/{id}/history".split(
		" ",
	);
const resources: Record<string, object> = {
	tasks: ref("Task"),
	"tasks/{id}": ref("Task"),
	"spaces/{id}/pending": ref("Fact"),
	"facts/{id}/history": ref("Fact"),
	"facts/{id}/resolve": ref("Fact"),
	"spaces/{id}/schemas": ref("Schema"),
	"spaces/{id}/views": ref("View"),
	"views/{id}": ref("View"),
};
const row = z.object({ id: c.id, revision: c.rev });
const named = row.extend({ title: z.string() });
const profile = z.object({
	id: c.id,
	schoolId: c.id,
	role: z.string(),
	name: c.id,
	username: c.id,
	permissions: z.array(z.string()),
});
const record = row.extend({
	values: z.record(c.id, c.value).optional(),
	schema_id: c.id,
	facts: z.array(c.fact),
});
const draft = z.object({
	id: c.id,
	version: c.rev,
	classId: c.id,
	assignmentId: c.id,
	title: c.label,
	numbers: c.numbers,
	sourceRevision: z.string(),
});
const approval = z.object({
	approval_id: c.id,
	taskId: c.id,
	userId: c.id,
	status: z.enum([
		"pending",
		"approved",
		"rejected",
		"executing",
		"executed",
		"failed",
		"expired",
	]),
	operation_hash: z.string(),
	expires_at: z.iso.datetime(),
	operation: z.object({
		summary: z.string(),
		tool_id: z.enum(["publish_assignment", "grade_homework"]),
		arguments: z.union([
			draft,
			z.object({
				classId: c.id,
				assignmentId: c.id,
				studentId: c.id,
				files: z.array(c.id),
				revision: z.string(),
			}),
		]),
	}),
	receipt: z
		.union([
			z.object({ id: c.id, title: z.string(), questionCount: c.rev }),
			z.object({ submissionId: c.id, recognized: z.boolean() }),
		])
		.optional(),
});
const tool = z.object({
	id: c.id,
	name: c.id,
	inputSchema: z.record(z.string(), z.unknown()),
	description: z.string(),
	requiredPermissions: z.array(z.string()),
	riskLevel: z.enum(["read", "draft", "write"]),
	requiresApproval: z.boolean(),
});
const schemaOut = c.schema.extend({ id: c.id, space_id: c.id, version: c.rev });
const outputs: Record<string, z.ZodType> = {
	health: z.object({ status: z.literal("ok") }),
	capabilities: z.object({
		events: z.array(z.string()),
		views: z.array(z.string()),
		attachments: z.boolean(),
	}),
	"auth/login": profile,
	"auth/register": profile,
	trace: c.traceView,
	"trace/action": c.traceView,
	"trace/catalog": z.object({ items: z.array(c.extension) }),
	"trace/read": z.object({ content: z.string() }),
	school: z.object({
		name: z.string().nullable(),
		admin: z.boolean(),
		canBind: z.boolean(),
	}),
	"school/teachers": z.object({ username: c.id }),
	"workbenches/{id}": z.object({
		url: z
			.url()
			.describe(
				"Launch from the signed-in CampusTalk origin. HTTPS deployments use a same-origin /_open/{id} redirect. Every registered school is provisioned independently.",
			),
	}),
	"school/imports": z.object({
		id: c.id,
		ai: z.boolean(),
		expiresAt: z.iso.datetime(),
		items: z.array(z.object({ username: c.id, name: c.label })),
	}),
	"school/imports/{id}/confirm": z.object({
		items: z.array(
			z.object({
				username: c.id,
				password: z.string(),
				pending: z.array(z.enum(["MSH", "MC"])),
			}),
		),
	}),
	"school/invite": z.object({ code: z.string(), expiresAt: z.iso.datetime() }),
	"school/bind": z.object({ name: z.string() }),
	"auth/me": profile,
	sessions: named,
	"sessions/{id}": named,
	"sessions/{id}/messages": row.extend({
		role: z.enum(["user", "assistant"]),
		content: z.string(),
		task_id: c.id,
	}),
	"tasks/{id}/cancel": z.object({ id: c.id, status: c.status }),
	"tasks/{id}/drafts/{draftId}": draft,
	"tasks/{id}/approvals": approval.extend({ id: c.id, revision: c.rev }),
	"approvals/{id}": approval,
	"approvals/{id}/decision": approval,
	"model-providers": z.object({
		items: z.array(
			z.object({
				provider: z.string(),
				baseURL: z.string(),
				toolCalling: z.boolean(),
			}),
		),
	}),
	"models/{id}/share": z.object({ enabled: z.boolean() }),
	"models/{id}/test": z.object({ connected: z.boolean() }),
	models: z.object({
		personal: z.boolean().optional(),
		shared: z.boolean().optional(),
		grant_revision: z.int().nonnegative().optional(),
		provider: z.string().optional(),
		baseURL: z.string().optional(),
		revision: c.rev.optional(),
		id: c.id,
		name: z.string(),
		configured: z.boolean(),
		model: z.string().optional(),
		capabilities: z
			.object({
				streaming: z.boolean(),
				toolCalling: z.boolean(),
				vision: z.boolean(),
				structuredOutput: z.boolean(),
			})
			.optional(),
	}),
	tools: tool,
	"tools/{id}": tool,
	integrations: z.object({
		name: c.id,
		id: c.id,
		status: z.enum(["configured", "disconnected"]),
		reason: z.enum(["unconfigured", "unlinked", "linked"]).optional(),
	}),
	spaces: named.extend({ name: z.string() }),
	"spaces/{id}/review": z.union([row, schemaOut]),
	"spaces/{id}": named.extend({
		seq: z.int().nonnegative(),
		changes: z.array(c.spaceChange).optional(),
		archived: z.array(record).optional(),
		schemas: z.array(schemaOut),
		records: z.array(record),
		views: z.array(c.view.loose()),
	}),
	"schemas/{id}": schemaOut,
	"views/{id}/actions": record,
	"views/{id}/data": record,
	"spaces/{id}/records": record,
	files: row.extend({ name: z.string(), size: z.number() }),
	"files/{id}": row.extend({ name: z.string(), size: z.number() }),
};
// Relay list endpoints predate cursor envelopes and return arrays directly.
const relayLists = new Set([
	"classes",
	"classes/{id}/tasks",
	"classes/{id}/proposals",
	"classes/{id}/proposals/{proposalId}/trials",
	"relay/counter-examples",
]);
const queries: Record<string, string[]> = {
	...learningQueries,
	...twinQueries,
	...economyQueries,
	"relay/counter-examples": ["template!", "classId"],
	"classes/{id}/rules": ["template!"],
	"classes/{id}/tasks": ["template", "status", "assigneeId"],
	"classes/{id}/benefit": ["proposalId"],
};
const member = z.looseObject({
	id: c.id,
	userId: c.id,
	role: c.memberInput.shape.role,
	active: z.boolean(),
	label: z.string().nullable(),
});
const room = z.looseObject({
	id: c.id,
	name: z.string(),
	timezone: z.string(),
	grade: z.string().nullable(),
});
const detail = room.extend({
	myMemberId: z.string(),
	members: z.array(member),
});
const duty = z.looseObject({
	id: c.id,
	classId: c.id,
	title: z.string(),
	status: z.string(),
	revision: c.rev,
	template: c.id,
	assigneeId: z.string().nullable(),
	dueAt: z.string().nullable(),
});
const recordStatus = z.looseObject({ id: c.id, status: z.string() });
const entry = recordStatus.extend({
	points: z.int(),
	kind: c.pointsSettle.shape.kind,
	recipientType: c.pointsSettle.shape.recipientType,
	recipientId: z.string(),
});
const totals = z.array(z.looseObject({ id: c.id, points: z.int() }));
const relayResponses: Record<string, z.ZodType> = {
	...learningResponses,
	...twinResponses,
	...economyResponses,
	"get classes": room.extend({ myRole: c.memberInput.shape.role }),
	"post classes": detail,
	"get classes/{id}": detail,
	"patch classes/{id}": room,
	"post classes/{id}/members": member,
	"patch classes/{id}/members/{memberId}": member,
	"get classes/{id}/tasks": duty,
	"get classes/{id}/tasks/{taskId}": duty,
	"post classes/{id}/tasks": duty,
	"post classes/{id}/tasks/{taskId}/actions": duty,
	"get classes/{id}/rules": z.looseObject({
		saved: z.boolean(),
		id: z.string(),
		version: z.int(),
		title: z.string(),
		rule: c.ruleSchema,
	}),
	"get classes/{id}/proposals": recordStatus,
	"get classes/{id}/proposals/{proposalId}/trials": recordStatus,
	"get classes/{id}/points": z.looseObject({
		persons: totals,
		groups: totals,
		public: z.int(),
		entries: z.array(entry),
		appeals: z.array(recordStatus),
	}),
	"post classes/{id}/points/settle": entry,
	"post classes/{id}/points/{entryId}/review": entry,
	"post classes/{id}/points/{entryId}/appeal": recordStatus,
	"post classes/{id}/points/appeals/{appealId}/decide": recordStatus,
	"get relay/templates": z.looseObject({
		items: z.array(
			z.looseObject({
				id: c.id,
				title: z.string(),
				roles: z.array(z.string()),
			}),
		),
	}),
	"get relay/demo": z.looseObject({
		target: z.array(z.string()),
		rules: z.array(z.looseObject({ label: z.string() })),
	}),
	"post relay/verify": z.looseObject({
		total: z.int(),
		set: z.string(),
		counterexamples: z.array(z.looseObject({})),
		metrics: z.looseObject({}),
	}),
};
const patchPaths = [
	"sessions/{id}",
	"schemas/{id}",
	"views/{id}",
	"tasks/{id}/drafts/{draftId}",
	"classes/{id}",
	"classes/{id}/members/{memberId}",
];
const operations = Object.entries({
	get: [
		...lists,
		"model-providers",
		"health",
		"capabilities",
		"trace",
		"auth/me",
		"school",
		"sessions/{id}",
		"tasks/{id}",
		"tasks/{id}/events",
		"spaces/{id}/events",
		"tools/{id}",
		"spaces/{id}",
		"views/{id}",
		"files/{id}",
		"files/{id}/content",
	],
	post: [
		...Object.keys(allInputs).filter((p) => !patchPaths.includes(p)),
		"school/imports",
		"auth/logout",
		"tasks/{id}/cancel",
		"files",
	],
	patch: patchPaths,
	delete: ["sessions/{id}", "files/{id}"],
});
operations.push([
	"get",
	[
		...relayLists,
		...learningGets,
		...twinGets,
	...economyGets,
		"classes/{id}",
		"relay/templates",
		"relay/demo",
		"classes/{id}/rules",
		"classes/{id}/tasks/{taskId}",
		"classes/{id}/proposals/{proposalId}/handover",
		"classes/{id}/points",
		"classes/{id}/benefit",
	],
]);
for (const [method, names] of operations) {
	for (const p of names) {
		const list = method === "get" && lists.includes(p),
			sse = p.endsWith("/events"),
			submit =
				method === "post" &&
				(p === "tasks" || p.endsWith("/messages") || p.endsWith("/answer"));
		const body = ["post", "patch"].includes(method) && allInputs[p];
		const relayResponse = relayResponses[method + " " + p];
		const item = relayResponse
			? json(relayResponse)
			: method === "post" && p === "models"
				? json(z.object({ id: c.id }))
				: method === "delete"
					? obj
					: (resources[p] ?? (outputs[p] ? json(outputs[p]) : obj));
		const data = submit
			? ref("Accepted")
			: method === "get" && relayLists.has(p)
				? { type: "array", items: item }
				: list
					? {
							type: "object",
							required: ["items", "next_cursor"],
							properties: {
								items: { type: "array", items: item },
								next_cursor: { type: ["string", "null"] },
							},
						}
					: item;
		const content = sse
			? {
					"text/event-stream": {
						schema: str,
						"x-event-schema": ref("TaskEvent"),
					},
				}
			: p.endsWith("/content")
				? {
						"application/octet-stream": {
							schema: { type: "string", format: "binary" },
						},
					}
				: media(wrap(data));
		paths[`/${p}`] ??= {};
		const route = paths[`/${p}`];
		route[method] = {
			operationId: `${method}_${p.replaceAll(/[{}]/g, "").replaceAll("/", "_")}`,
			security: ["health", "auth/login", "auth/register"].includes(p)
				? []
				: [{ session: [] }],
			parameters: [
				...Array.from(p.matchAll(/\{(\w+)\}/g), (m) => ({
					name: m[1],
					in: "path",
					required: true,
					schema: json(c.id),
				})),
				...(method === "get"
					? (queries[p] ?? []).map((q) => ({
							name: q.replace("!", ""),
							in: "query",
							required: q.endsWith("!"),
							schema: str,
						}))
					: []),
				...(list
					? [
							{
								name: "limit",
								in: "query",
								schema: {
									type: "integer",
									minimum: 1,
									maximum: 100,
									default: 50,
								},
							},
							{ name: "cursor", in: "query", schema: str },
						]
					: []),
				...(sse ? [{ in: "header", name: "Last-Event-ID", schema: str }] : []),
				...(method !== "get"
					? [
							{
								in: "header",
								name: "X-CampusTalk",
								description:
									"Require X-CampusTalk: 1 or X-Requested-With: CampusTalk and trusted Origin",
								required: false,
								schema: { const: "1", type: "string" },
							},
							{
								in: "header",
								name: "X-Requested-With",
								required: false,
								schema: { const: "CampusTalk", type: "string" },
							},
						]
					: []),
			],
			requestBody: body
				? { required: true, content: media(json(body)) }
				: p === "files" || p === "school/imports"
					? {
							required: true,
							content: {
								"multipart/form-data": {
									schema: {
										type: "object",
										required: ["file"],
										properties: {
											file: { type: "string", format: "binary" },
											...(p === "school/imports" ? { model: json(c.id) } : {}),
										},
									},
								},
							},
						}
					: undefined,
			responses: {
				[submit ? 202 : 200]: { description: "Success", content },
				default: { description: "Error", content: media(ref("Error")) },
			},
		};
	}
}
const { version } = JSON.parse(readFileSync("../../package.json", "utf8"));
const doc = {
	openapi: "3.1.0",
	info: { title: "CampusTalk Gateway", version },
	servers: [{ url: "/api/v1" }],
	paths,
	components: {
		securitySchemes: { session: { type: "apiKey", in: "cookie", name: "ct" } },
		schemas: {
			Task: json(c.task),
			Fact: json(c.fact),
			View: json(
				c.view.extend({
					id: c.id,
					revision: c.rev,
					schema_version: c.rev,
					space_id: c.id,
					actions: z.array(
						z.object({
							id: c.id,
							label: c.label,
							requires_approval: z.boolean(),
						}),
					),
				}),
			),
			Schema: json(
				c.schema.extend({ id: c.id, version: c.rev, space_id: c.id }),
			),
			Accepted: json(c.accepted),
			TaskEvent: json(c.event),
			Artifact: json(c.artifact),
			Error: json(
				z.object({
					ok: z.literal(false),
					request_id: z.string(),
					requestId: z.string(),
					error: z.object({
						message: z.string(),
						code: z.string(),
						retryable: z.boolean(),
					}),
				}),
			),
		},
	},
};
Object.assign(doc.components.schemas, definitions);
writeFileSync(
	"../../packages/contracts/openapi.yaml",
	stringify(doc, { aliasDuplicateObjects: false }),
);
