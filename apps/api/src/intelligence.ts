import { z } from "zod";
import { send } from "./events.js";
import * as c from "./shared.js";
import {
	check,
	uid,
	create,
	db,
	get,
	save,
	audit,
	hash,
	type Tx,
} from "./core.js";
type Field = z.infer<typeof c.field>;
type Fact = z.infer<typeof c.fact>;
type Schema = z.infer<typeof c.schema> & {
	id: string;
	space_id: string;
	version: number;
};
type View = z.infer<typeof c.view> & {
	id: string;
	space_id: string;
	revision: number;
	schema_version: number;
	actions: { id: string; label: string; requires_approval: boolean }[];
};
type RecordState = {
	id: string;
	schema_id: string;
	revision: number;
	facts: Fact[];
};
export type Space = {
	seq: number;
	title: string;
	schemas: Schema[];
	history: Schema[];
	views: View[];
	records: RecordState[];
	versions: Fact[];
	task_id?: string;
};
export const blank = (title: string, task_id?: string): Space => ({
	seq: 0,
	title,
	task_id,
	schemas: [],
	history: [],
	views: [],
	records: [],
	versions: [],
});
function find<T extends { id: string }>(items: T[], id: string) {
	const item = items.find((i) => i.id === id);
	check(item, 404);
	return item;
}
export function register(
	space: Space,
	space_id: string,
	input: unknown,
	id = uid(),
) {
	const s = c.schema.parse(input),
		old = space.schemas.find((a) => a.id === id);
	check(
		!space.schemas.some(
			(other) =>
				other.id !== id &&
				other.fields.some((f) => s.fields.some((x) => x.id === f.id)),
		),
		422,
	);
	for (const key of ["key", "id"] as const)
		check(new Set(s.fields.map((f) => f[key])).size === s.fields.length, 422);
	for (const f of s.fields)
		if (f.type === "enum") check(f.options?.length, 422);
	if (old) {
		for (const f of old.fields) {
			const next = s.fields.find((a) => a.id === f.id);
			check(
				next &&
					next.type === f.type &&
					next.key === f.key &&
					next.required === f.required &&
					f.options?.every((x) => next.options?.includes(x)) !== false,
			);
		}
		check(
			s.fields.every(
				(f) => !f.required || old.fields.some((a) => a.id === f.id),
			),
		);
		space.history.push(old);
		space.schemas = space.schemas.filter((a) => a !== old);
		for (const v of space.views)
			if (v.schema_id === id) {
				v.schema_version++;
				v.revision++;
			}
	}
	const result = { ...s, id, space_id, version: (old?.version ?? 0) + 1 };
	space.schemas.push(result);
	return result;
}
export function defineView(
	space: Space,
	space_id: string,
	input: unknown,
	id = uid(),
) {
	const v = c.view.parse(input),
		s = find(space.schemas, v.schema_id),
		old = space.views.find((a) => a.id === id);
	check(!old || old.schema_id === v.schema_id);
	const fields = v.columns.map((col) => find(s.fields, col.field_id));
	check(new Set(fields).size === fields.length, 422);
	if (["metric", "chart"].includes(v.type))
		check(
			fields.some((f) => ["integer", "number"].includes(f.type)),
			422,
		);
	if (v.type === "timeline")
		check(
			fields.some((f) => ["datetime", "date"].includes(f.type)),
			422,
		);
	const actions = [
		{ id: "edit_record", label: "编辑记录", requires_approval: false },
	];
	if (s.fields.every((f) => !f.required || fields.includes(f)))
		actions.push({
			id: "create_record",
			label: "添加记录",
			requires_approval: false,
		});
	const result = {
		...v,
		id,
		space_id,
		revision: (old?.revision ?? 0) + 1,
		schema_version: s.version,
		actions,
	};
	space.views = space.views.filter((a) => a !== old);
	space.views.push(result);
	return result;
}
function validate(space: Space, f: Field, value: unknown) {
	const scalar = {
		string: z.string(),
		integer: z.int(),
		number: z.number(),
		boolean: z.boolean(),
		date: z.iso.date(),
		datetime: z.iso.datetime(),
		enum: z.string().refine((x) => f.options?.includes(x)),
		reference: c.id.refine((x) => space.records.some((r) => r.id === x)),
	};
	check(scalar[f.type].safeParse(value).success, 422);
}
function invalidate(s: Space, id: string) {
	const changed = new Set([id]);
	for (const dep of changed)
		for (const r of s.records)
			for (const f of r.facts) {
				if (
					!changed.has(f.id) &&
					f.status !== "superseded" &&
					f.dependencies.includes(dep)
				) {
					s.versions.push(structuredClone(f));
					f.revision++;
					r.revision++;
					f.status = "conflicted";
					changed.add(f.id);
				}
			}
}
export function resolveFact(
	s: Space,
	id: string,
	input: z.infer<typeof c.resolve>,
	source_id: string,
) {
	const r = s.records.find((a) => a.facts.some((f) => f.id === id));
	check(r, 404);
	const f = find(r.facts, id),
		schema = find(s.schemas, r.schema_id);
	check(f.revision === input.expected_revision && f.status !== "superseded");
	const field = find(schema.fields, f.field_id);
	if (input.decision !== "reject")
		check(
			f.dependencies.every(
				(d) =>
					find(
						s.records.flatMap((a) => a.facts),
						d,
					).status === "confirmed",
			),
		);
	if (input.decision === "correct") {
		check(input.reason && input.value !== undefined, 422);
		validate(s, field, input.value);
	} else check(input.value === undefined, 422);
	s.versions.push(structuredClone(f));
	f.revision++;
	r.revision++;
	f.schema_version = schema.version;
	f.status = input.decision === "reject" ? "superseded" : "confirmed";
	if (input.value !== undefined) f.value = input.value;
	f.evidence.push({
		source_type: input.decision,
		source_id,
		reason: input.reason,
	});
	if (input.decision !== "confirm") invalidate(s, id);
	return f;
}
export function applyAction(
	s: Space,
	id: string,
	a: z.infer<typeof c.action>,
	messageId?: string,
	fieldKinds?: ReadonlyMap<string, Fact["kind"]>,
) {
	const v = find(s.views, id),
		schema = find(s.schemas, v.schema_id);
	check(
		v.actions.some((x) => x.id === a.action_id) &&
			Object.keys(a.arguments).length > 0,
		422,
	);
	const fresh = a.action_id === "create_record";
	check(fresh ? !a.record_id : !!a.record_id, 422);
	const r: RecordState = fresh
		? { id: uid(), schema_id: schema.id, revision: 1, facts: [] }
		: find(s.records, a.record_id ?? "");
	check(r.schema_id === schema.id && v.revision === a.expected_revision);
	const deps = a.dependencies ?? [];
	for (const d of deps) {
		const parent = find(
			s.records.flatMap((x) => x.facts),
			d,
		);
		check(parent.status === "confirmed" && parent.subject_id !== r.id, 422);
	}
	for (const [field_id, value] of Object.entries(a.arguments)) {
		const field = find(schema.fields, field_id);
		check(
			v.columns.some((col) => col.field_id === field_id),
			422,
		);
		validate(s, field, value);
		const old = r.facts.find((f) => f.field_id === field_id);
		if (old) {
			check(!messageId, 403);
			s.versions.push(structuredClone(old));
			invalidate(s, old.id);
		}
		const kind = old?.kind ?? fieldKinds?.get(field_id) ?? a.kind ?? "fact";
		const next: Fact = {
			id: old?.id ?? uid(),
			field_id,
			subject_id: r.id,
			kind,
			value,
			status: messageId || kind === "inference" ? "pending" : "confirmed",
			revision: (old?.revision ?? 0) + 1,
			schema_version: schema.version,
			dependencies: old?.dependencies ?? deps,
			evidence: [
				...(old?.evidence ?? []),
				{
					source_type: messageId ? "user_message" : "view_action",
					source_id: messageId ?? a.client_action_id,
				},
			],
		};
		r.facts = r.facts.filter((x) => x !== old);
		r.facts.push(next);
	}
	check(
		schema.fields.every(
			(f) => !f.required || r.facts.some((x) => x.field_id === f.id),
		),
		422,
	);
	if (fresh) s.records.push(r);
	else r.revision++;
	return r;
}
export async function locate(tx: Tx, owner: string, kind: string, id: string) {
	const key = kind === "space" ? id : (await get(tx, owner, kind, id)).parent;
	const row = await get(tx, owner, "space", key);
	return { row, s: row.body as unknown as Space };
}
export async function mutate(
	owner: string,
	kind: string,
	id: string,
	body: unknown,
	emit: (
		tx: Tx,
		task: string,
		type: c.TaskEvent["type"],
		data: object,
	) => Promise<void>,
) {
	return db.$transaction(async (tx) => {
		const { s, row } = await locate(tx, owner, kind.split(":")[0], id);
		let result: object,
			type: c.TaskEvent["type"] = "facts.updated";
		if (kind === "space:schema" || kind === "schema") {
			const { expected_revision, ...input } = c.schema
				.extend({ expected_revision: c.rev.optional() })
				.parse(body);
			if (kind === "schema")
				check(find(s.schemas, id).version === expected_revision);
			const schema = register(s, row.id, input, kind === "schema" ? id : uid());
			if (kind !== "schema")
				await create(tx, owner, "schema", {}, row.id, schema.id);
			result = schema;
			type = "schema.updated";
		} else if (kind === "space:view" || kind === "view") {
			const { expected_revision, ...input } = c.view
				.extend({ expected_revision: c.rev.optional() })
				.parse(body);
			if (kind === "view")
				check(find(s.views, id).revision === expected_revision);
			const v = defineView(s, row.id, input, kind === "view" ? id : uid());
			if (kind !== "view") await create(tx, owner, "view", {}, row.id, v.id);
			result = v;
			type = "view.updated";
		} else if (kind === "fact") {
			result = resolveFact(s, id, c.resolve.parse(body), uid());
		} else {
			const a = c.action.parse(body),
				dedupe = hash([owner, id, a.client_action_id]);
			const prev = await tx.document.findUnique({ where: { dedupe } });
			if (prev) {
				const p = prev.body as { hash: string; result: object };
				check(p.hash === hash(a));
				return p.result;
			}
			const r = applyAction(s, id, a);
			result = r;
			for (const f of r.facts)
				if (
					f.revision === 1 &&
					!(await tx.document.findUnique({ where: { id: f.id } }))
				)
					await create(tx, owner, "fact", {}, row.id, f.id);
			await create(
				tx,
				owner,
				"action",
				{ hash: hash(a), result },
				row.id,
				uid(),
				dedupe,
			);
		}
		if (type === "facts.updated") for (const v of s.views) v.revision++;
		await save(tx, row, s);
		await audit(tx, owner, id, kind, { revision: row.revision });
		const payload = {
			space_id: row.id,
			revision: row.revision,
			...(type === "schema.updated"
				? {
						schema_id: (result as Schema).id,
						version: (result as Schema).version,
					}
				: type === "view.updated"
					? {
							view_id: (result as View).id,
							revision: (result as View).revision,
						}
					: {}),
		};
		await send(tx, row, type, payload);
		if (s.task_id) await emit(tx, s.task_id, type, payload);
		return result;
	});
}
