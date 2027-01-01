import type { Document, User } from "@prisma/client";
import { z } from "zod";
import * as c from "./shared.js";
import { check, uid, create, hash, type Tx } from "./core.js";
import {
	applyAction,
	blank,
	register,
	defineView,
	find,
	validate,
	type Space,
} from "./space.js";
import { locate } from "./intelligence.js";
import { send, state } from "./events.js";
import { scope } from "./campus.js";

type Reading = {
	source: z.infer<typeof c.source>;
	assignment: { title: string; subject: string; id: string };
	knowledge: { title: string; correctRate: number }[];
};
// One instance per run. Only the campus adapter supplies readings.
export class EvidenceRegistry {
	constructor(readonly selectedSpace?: string) {}
	private readings = new Map<
		string,
		Reading & { owner: string; school: string }
	>();
	record(data: Reading, user: User) {
		const id = uid();
		this.readings.set(id, {
			owner: user.id,
			school: user.schoolId,
			source: data.source,
			assignment: data.assignment,
			knowledge: data.knowledge,
		});
		return id;
	}
	async resolve(tx: Tx, user: User, id: string) {
		const reading = this.readings.get(id);
		check(
			reading && reading.owner === user.id && reading.school === user.schoolId,
			422,
			"UNKNOWN_EVIDENCE",
		);
		const link = await tx.identity.findUnique({
			where: { owner_system: { owner: user.id, system: "MSH" } },
		});
		check(
			link &&
				link.schoolId === user.schoolId &&
				scope
					.parse(link.externalScope)
					.classes.some(
						(g) =>
							g.id === reading.source.scope &&
							g.assignments.includes(reading.assignment.id),
					),
			403,
		);
		return reading;
	}
}
export const identityLabel =
	/^(学生|学生姓名|姓名|学生代号|学号|学生名字|名字|学生名称)$/;
export function excerpt(content: string, names: string[], name: unknown) {
	if (!names.length) return content;
	check(typeof name === "string" && name.length > 0, 422);
	const pattern = new RegExp(
		[...new Set(names)]
			.sort((a, b) => b.length - a.length)
			.map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
			.join("|"),
		"g",
	);
	const hits = [...content.matchAll(pattern)];
	const parts = hits.flatMap((hit, i) =>
		hit[0] === name
			? [
					content
						.slice(hit.index, hits[i + 1]?.index)
						.split(
							/[；;。\n、]|[，,](?!\s*(?:错|得分|成绩|分数|共做|总题数|错误数|错题数))/,
						)[0],
				]
			: [],
	);
	check(parts.length, 422);
	return parts.at(-1) as string;
}
export function matches(text: string, value: unknown, label: string) {
	if (typeof value !== "number")
		return !!String(value).trim() && text.includes(String(value));
	const numbers = [...text.matchAll(/-?\d+(?:\.\d+)?/g)];
	const errors = /错题|错词|错误/.test(label);
	const scores = /得分|分数|成绩/.test(label);
	if (!errors && !scores) return numbers.some((m) => m[0] === String(value));
	const candidates = numbers.filter((m) => {
		const before = text.slice(0, m.index);
		const after = text.slice(m.index + m[0].length);
		if (errors)
			return /(?:错(?:了|题数|词数|误数|题|词|误)?)[为是：:\s]*$/.test(before);
		return /^分/.test(after) || /(得分|分数|成绩|得)[为是：:\s]*$/.test(before);
	});
	return candidates.length === 1 && candidates[0][0] === String(value);
}
const target = c.o({ space_id: c.id });
const change = target.extend({ expected_revision: c.rev });
export const operations = [
	["list_spaces", "查找自己的信息空间", c.o({})],
	["get_space", "读取空间结构、视图和当前版本", target],
	[
		"query_records",
		"读取本人记录、待确认修订与来源。offset 分页",
		target.extend({
			offset: z.int().nonnegative().optional(),
			pending: z.boolean().optional(),
		}),
	],
	[
		"propose_fact_update",
		"更正已有记录。先查询记录，用空间版本、事实ID与本次原话中的新值。不得自行确认",
		change.extend({ fact_id: c.id, value: c.value }),
	],
	[
		"propose_fact",
		"把当前用户原话中的一行追加到已有表，使用字段ID",
		change.extend({ view_id: c.id, values: z.record(c.id, c.value) }),
	],
	[
		"refresh_space",
		"从本任务 get_assignment_stats 返回的 evidence_ids 创建或增量更新班级学科复习表。只提交凭据，系统按作业去重并自动绑定数据",
		c.o({ evidence_ids: z.array(c.id).min(1).max(10) }),
	],
	[
		"propose_schema_update",
		"提议新增一个非必填列，等待用户批准",
		change.extend({
			schema_id: c.id,
			schema_version: c.rev,
			field: c.field.extend({ required: z.literal(false) }),
		}),
	],
	[
		"propose_archive",
		"按明确姓名提议归档整行，等待用户批准",
		change.extend({ record_id: c.id }),
	],
	[
		"compare_mastery",
		"对比同一知识点两次已确认的班级正确率，按指定顺序计算差值，并保存待确认的推断和计划",
		change.extend({
			from_record: c.id,
			to_record: c.id,
			inference: c.label,
			plan: c.label,
		}),
	],
] as const;

async function importReadings(
	tx: Tx,
	user: User,
	ids: string[],
	registry: EvidenceRegistry,
) {
	const readings = await Promise.all(
		ids.map((id) => registry.resolve(tx, user, id)),
	);
	const first = readings[0];
	const collection = {
		school: user.schoolId,
		group: first.source.scope,
		subject: first.assignment.subject,
	};
	const dedupe = hash(["review", user.id, collection]);
	const previous = await tx.document.findUnique({ where: { dedupe } });
	if (registry.selectedSpace)
		check(previous?.id === registry.selectedSpace, 403, "SPACE_MISMATCH");
	const s = previous
		? (previous.body as unknown as Space)
		: blank(collection.subject + "复习记录");
	const row =
		previous ?? (await create(tx, user.id, "space", s, "", uid(), dedupe));
	check(row.owner === user.id && row.kind === "space", 403);
	if (!previous) {
		s.collection = collection;
		const schema = register(s, row.id, {
			name: "班级复习",
			fields: [
				["assignment", "作业"],
				["topic", "知识点"],
				["rate", "正确率（0–1）"],
			].map(([id, label]) => ({
				id,
				label,
				key: id,
				type: id === "rate" ? "number" : "string",
				required: true,
			})),
		});
		const view = defineView(s, row.id, {
			title: s.title,
			type: "table",
			schema_id: schema.id,
			columns: schema.fields.map((f) => ({ field_id: f.id, label: f.label })),
		});
		await create(tx, user.id, "schema", {}, row.id, schema.id);
		await create(tx, user.id, "view", {}, row.id, view.id);
	}
	const view = s.views.find((v) =>
		v.columns.some((c) => c.field_id === "rate"),
	);
	check(view);
	let added = 0;
	for (const [i, d] of readings.entries()) {
		check(
			d.assignment.subject === collection.subject &&
				d.source.scope === collection.group,
			403,
		);
		check(d.knowledge.length && d.knowledge.length <= 100, 422);
		const subject = d.assignment.id;
		const known = s.records.find((r) =>
			r.facts.some((f) =>
				f.evidence.some(
					(e) => e.source_type === "tool_result" && e.subject === subject,
				),
			),
		);
		if (known) {
			check(
				known.facts.some((f) =>
					f.evidence.some((e) => e.version === d.source.revision),
				),
				409,
				"SOURCE_CHANGED",
			);
			continue;
		}
		for (const [j, k] of d.knowledge.entries()) {
			const record = applyAction(
				s,
				view.id,
				{
					action_id: "create_record",
					client_action_id: uid(),
					expected_revision: view.revision,
					arguments: {
						assignment: d.assignment.title,
						topic: k.title,
						rate: k.correctRate,
					},
				},
				ids[i],
			);
			for (const f of record.facts) {
				const path =
					f.field_id === "assignment"
						? "assignment.title"
						: `knowledgePoints[${j}].${f.field_id === "rate" ? "correctRate" : "title"}`;
				f.evidence = [
					{
						source_type: "tool_result",
						source_id: ids[i],
						scope: collection.school + "/" + collection.group,
						subject,
						path,
						at: d.source.queriedAt,
						version: d.source.revision,
						quote:
							"MSH · " +
							d.assignment.title +
							" · " +
							k.title +
							" · " +
							k.correctRate,
					},
				];
				await create(tx, user.id, "fact", {}, row.id, f.id);
			}
			added++;
		}
	}
	return { s, row, added };
}
export async function memory(
	tx: Tx,
	task: Document,
	user: User,
	name: string,
	input: unknown,
	registry: EvidenceRegistry,
	messageId: string,
	content: string,
) {
	if (name === "list_spaces") {
		const spaces = await tx.document.findMany({
			where: { owner: user.id, kind: "space" },
			orderBy: { created: "desc" },
			take: 50,
		});
		return {
			items: spaces.map((r) => ({
				space_id: r.id,
				title: (r.body as unknown as Space).title,
				revision: r.revision,
			})),
		};
	}
	const loaded =
		name === "refresh_space"
			? await importReadings(
					tx,
					user,
					operations[5][2].parse(input).evidence_ids,
					registry,
				)
			: await locate(
					tx,
					user.id,
					"space",
					target.strip().parse(input).space_id,
				);
	const { s, row } = loaded;
	check(!s.collection || s.collection.school === user.schoolId, 403);
	const meta = { space_id: row.id, title: s.title, revision: row.revision };
	if (name === "get_space")
		return { ...meta, schemas: s.schemas, views: s.views, kinds: s.kinds };
	if (name === "query_records") {
		const { offset = 0, pending } = operations[2][2].parse(input);
		const records = s.records.filter(
			(r) =>
				!pending ||
				r.facts.some(
					(f) =>
						f.proposal || f.status === "pending" || f.status === "conflicted",
				),
		);
		return {
			...meta,
			total: records.length,
			records: records.slice(offset, offset + 20).map((r) => ({
				...r,
				facts: r.facts.map((f) => ({
					...f,
					evidence: f.evidence
						.filter((_, i) => i === 0 || i === f.evidence.length - 1)
						.map(({ quote: _, ...e }) => e),
				})),
			})),
		};
	}
	const analysis =
		name === "compare_mastery"
			? await compare(tx, user, row, s, input, task.id)
			: undefined;
	if (name !== "refresh_space" && !analysis) {
		check(!s.collection, 403);
		check(change.strip().parse(input).expected_revision === row.revision);
		if (name === "propose_schema_update") {
			const { schema_id, schema_version, field } =
				operations[6][2].parse(input);
			const schema = find(s.schemas, schema_id);
			check(schema.version === schema_version && content.includes(field.label));
			check(
				!schema.fields.some((f) => f.label === field.label) &&
					!s.changes?.some(
						(x) => x.type === "column" && x.field.id === field.id,
					),
			);
			const { id: _, version: __, space_id: ___, ...definition } = schema;
			register(
				structuredClone(s),
				row.id,
				{ ...definition, fields: [...schema.fields, field] },
				schema_id,
			);
			s.changes ??= [];
			s.changes.push(
				c.spaceChange.parse({
					type: "column",
					id: uid(),
					schema_id,
					schema_version,
					field,
					description: "新增可选列「" + field.label + "」",
				}),
			);
		} else if (name === "propose_archive") {
			const { record_id } = operations[7][2].parse(input);
			const record = find(s.records, record_id);
			const schema = find(s.schemas, record.schema_id);
			const identity = schema.fields.find((x) => identityLabel.test(x.label));
			const subject = record.facts.find(
				(f) => f.field_id === identity?.id && f.status !== "superseded",
			)?.value;
			check(
				typeof subject === "string" &&
					subject.length &&
					content.includes(subject) &&
					/删|归档|移除/.test(content),
				422,
			);
			check(
				s.records.filter((r) =>
					r.facts.some(
						(f) => f.field_id === identity?.id && f.value === subject,
					),
				).length === 1,
			);
			check(
				!s.changes?.some(
					(x) => x.type === "archive" && x.record_id === record_id,
				),
			);
			s.changes ??= [];
			s.changes.push(
				c.spaceChange.parse({
					type: "archive",
					id: uid(),
					record_id,
					record_revision: record.revision,
					description:
						"归档「" + subject + "」整行，共 " + record.facts.length + " 项",
				}),
			);
		} else if (name === "propose_fact_update") {
			const { fact_id, value } = operations[3][2].parse(input);
			const record = s.records.find((r) =>
				r.facts.some((f) => f.id === fact_id),
			);
			check(record, 404);
			const f = find(record.facts, fact_id);
			const schema = find(s.schemas, record.schema_id);
			const field = find(schema.fields, f.field_id);
			check(!f.proposal && f.status !== "superseded" && value !== f.value);
			validate(s, field, value);
			const identity = schema.fields.find((x) => identityLabel.test(x.label));
			const names = s.records.flatMap((r) =>
				r.facts
					.filter((x) => x.field_id === identity?.id)
					.map((x) => String(x.value)),
			);
			const subject = record.facts.find(
				(x) => x.field_id === identity?.id,
			)?.value;
			check(
				identity &&
					identity.id !== field.id &&
					names.filter((n) => n === subject).length === 1,
				422,
				"AMBIGUOUS_SUBJECT",
			);
			const quote = excerpt(content, names, subject);
			const clause = quote
				.split(/[，,。；;]/)
				.find((part) => part.includes(field.label));
			const proposed = clause
				?.slice(clause.indexOf(field.label) + field.label.length)
				.match(/^\s*(?:改成|改为|更正为|不是.+?是)\s*(.+)$/)?.[1];
			check(
				proposed &&
					matches(proposed, value, "") &&
					(typeof value !== "number" ||
						proposed.match(/^-?\d+(?:\.\d+)?/)?.[0] === String(value)),
				422,
				"UNVERIFIED_CHANGE",
			);
			s.versions.push(structuredClone(f));
			f.proposal = {
				value,
				evidence: {
					source_type: "user_message",
					source_id: messageId,
					subject: record.id,
					path: f.field_id,
					scope: user.id,
					version: "1",
					at: new Date().toISOString(),
					quote,
				},
			};
			f.revision++;
			record.revision++;
		} else {
			const { view_id, values } = operations[4][2].parse(input);
			const v = find(s.views, view_id),
				schema = find(s.schemas, v.schema_id);
			const identity = schema.fields.find((x) => identityLabel.test(x.label));
			const subject = identity && values[identity.id];
			const names = s.records.flatMap((r) =>
				r.facts
					.filter((x) => x.field_id === identity?.id)
					.map((x) => String(x.value)),
			);
			check(
				!identity || (typeof subject === "string" && !names.includes(subject)),
				422,
			);
			const quote = identity
				? excerpt(content, [...names, String(subject)], subject)
				: content;
			const kinds = new Map(
				schema.fields.map((x) => [
					x.id,
					s.kinds?.[x.id] ?? ("inference" as const),
				]),
			);
			for (const [key, value] of Object.entries(values))
				check(matches(quote, value, find(schema.fields, key).label), 422);
			const record = applyAction(
				s,
				view_id,
				{
					action_id: "create_record",
					client_action_id: uid(),
					arguments: values,
					expected_revision: v.revision,
				},
				messageId,
				kinds,
			);
			for (const f of record.facts) {
				f.evidence[0].quote = quote;
				await create(tx, user.id, "fact", {}, row.id, f.id);
			}
		}
	}
	const added = "added" in loaded ? loaded.added : 1;
	if (added) {
		for (const view of s.views) view.revision++;
		Object.assign(row, { body: s });
		await send(tx, row, "facts.updated", {
			space_id: row.id,
			revision: row.revision + 1,
		});
		await send(tx, task, "facts.updated", {
			space_id: row.id,
			revision: row.revision,
		});
	}
	const receipt = c.artifact.parse({
		id: row.id,
		type: "text",
		version: row.revision,
		title: s.title,
		data: {
			text: analysis
				? analysis.quote + "，差值 " + analysis.change + "。分析与计划待确认。"
				: added
					? "有新内容待确认"
					: "这些作业已记录",
		},
		sources: [],
	});
	state(task).artifacts = [
		...state(task).artifacts.filter((a) => a.id !== row.id),
		receipt,
	];
	await send(tx, task, "artifact.upsert", receipt);
	return { ...meta, revision: row.revision, added, analysis };
}
// Compare two explicitly ordered observations. The model supplies commentary
// only. Every number and dependency comes from the current space snapshot.
async function compare(
	tx: Tx,
	user: User,
	row: Document,
	s: Space,
	input: unknown,
	taskId: string,
) {
	const args = operations[8][2].parse(input);
	check(s.collection && args.expected_revision === row.revision);
	function observation(id: string) {
		const record = find(s.records, id);
		const read = (key: string) => {
			const f = record.facts.find((f) => f.field_id === key);
			check(
				f &&
					f.kind === "fact" &&
					f.status === "confirmed" &&
					!f.proposal &&
					f.evidence[0]?.source_type === "tool_result",
				422,
				"CONFIRMED_FACT_REQUIRED",
			);
			return f;
		};
		const rate = read("rate");
		check(
			typeof rate.value === "number" && rate.value >= 0 && rate.value <= 1,
			422,
		);
		return {
			rate: rate.value,
			topic: read("topic").value,
			title: read("assignment").value,
			source: rate.evidence[0].subject,
			facts: record.facts,
		};
	}
	const a = observation(args.from_record),
		b = observation(args.to_record);
	check(
		a.topic === b.topic && a.source !== b.source,
		422,
		"INCOMPATIBLE_OBSERVATIONS",
	);
	const deps = [...a.facts, ...b.facts];
	check(
		!s.records.some((r) =>
			r.facts.some(
				(f) =>
					f.field_id === "change" &&
					f.dependencies.join() === deps.map((x) => x.id).join() &&
					["confirmed", "pending"].includes(f.status),
			),
		),
		409,
	);
	let view = s.views.find((v) =>
		v.columns.some((f) => f.field_id === "change"),
	);
	if (!view) {
		const schema = register(s, row.id, {
			name: "复习建议",
			fields: [
				["change", "正确率差值"],
				["interpretation", "分析"],
				["practice", "复习计划"],
			].map(([id, label]) => ({
				id,
				label,
				key: id,
				type: id === "change" ? "number" : "string",
				required: true,
			})),
		});
		view = defineView(s, row.id, {
			title: schema.name,
			type: "table",
			schema_id: schema.id,
			columns: schema.fields.map((f) => ({ field_id: f.id, label: f.label })),
		});
		await create(tx, user.id, "schema", {}, row.id, schema.id);
		await create(tx, user.id, "view", {}, row.id, view.id);
	}
	const change = Number((b.rate - a.rate).toFixed(6));
	const record = applyAction(
		s,
		view.id,
		{
			action_id: "create_record",
			client_action_id: uid(),
			expected_revision: view.revision,
			arguments: {
				change,
				interpretation: args.inference,
				practice: args.plan,
			},
			dependencies: deps.map((x) => x.id),
		},
		taskId,
		new Map([
			["change", "fact"],
			["interpretation", "inference"],
			["practice", "plan"],
		]),
	);
	const quote = `${a.topic} · ${a.title}（${a.rate}）→ ${b.title}（${b.rate}）`;
	for (const f of record.facts) {
		const at = new Date().toISOString();
		f.evidence = deps.map((x) => ({
			source_type: "existing_fact",
			source_id: x.id,
			scope: row.id,
			subject: x.subject_id,
			version: String(x.revision),
			path: x.field_id,
			at,
		}));
		f.evidence.push({
			source_type: f.kind === "fact" ? "calculation" : "model_inference",
			source_id: taskId,
			scope: row.id,
			subject: record.id,
			path: f.kind === "fact" ? "to.rate - from.rate" : f.field_id,
			version: "1",
			quote,
			at,
		});
		await create(tx, user.id, "fact", {}, row.id, f.id);
	}
	return { change, quote };
}
