import { z } from "zod";
import * as c from "./shared.js";
import { check, uid } from "./core.js";
type Field = z.infer<typeof c.field>;
type Fact = z.infer<typeof c.fact>;
export type Schema = z.infer<typeof c.schema> & {
	id: string;
	space_id: string;
	version: number;
};
export type View = z.infer<typeof c.view> & {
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
	kinds?: Record<string, Fact["kind"]>;
	collection?: { school: string; group: string; subject: string };
	title: string;
	schemas: Schema[];
	history: Schema[];
	changes?: z.infer<typeof c.spaceChange>[];
	archived?: RecordState[];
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
export function find<T extends { id: string }>(items: T[], id: string) {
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
export function validate(space: Space, f: Field, value: unknown) {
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
export function invalidate(s: Space, id: string) {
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
	check(
		f.revision === input.expected_revision &&
			(f.status !== "superseded" || input.decision === "undo"),
	);
	const field = find(schema.fields, f.field_id);
	if (input.decision === "undo") {
		const previous = s.versions.findLast(
			(x) => x.id === id && x.revision === f.revision - 1,
		);
		check(
			previous &&
				!f.proposal &&
				previous.status !== "conflicted" &&
				["confirm", "reject", "user_correction", "correct"].includes(
					f.evidence.at(-1)?.source_type ?? "",
				),
		);
		if (previous.status === "confirmed")
			check(
				previous.dependencies.every(
					(d) =>
						find(
							s.records.flatMap((r) => r.facts),
							d,
						).status === "confirmed",
				),
			);
		s.versions.push(structuredClone(f));
		Object.assign(f, { value: previous.value, revision: f.revision + 1 });
		f.status = previous.status;
		f.evidence.push({
			source_type: "undo",
			source_id,
			at: new Date().toISOString(),
		});
		r.revision++;
		invalidate(s, id);
		return f;
	}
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
	if (
		f.status === "conflicted" &&
		f.evidence.some(
			(e) =>
				e.source_type === "calculation" || e.source_type === "model_inference",
		)
	)
		check(input.decision === "reject", 409, "SOURCE_CHANGED");
	if (input.decision === "correct") {
		check(input.reason && input.value !== undefined, 422);
		validate(s, field, input.value);
		if (s.collection && field.id === "rate")
			check(
				typeof input.value === "number" && input.value >= 0 && input.value <= 1,
				422,
			);
	} else check(input.value === undefined, 422);
	s.versions.push(structuredClone(f));
	f.revision++;
	r.revision++;
	f.schema_version = schema.version;
	const proposal = f.proposal;
	if (proposal) {
		if (input.decision !== "reject") {
			f.value = proposal.value;
			f.status = "confirmed";
			f.evidence.push(proposal.evidence);
		}
		delete f.proposal;
	} else f.status = input.decision === "reject" ? "superseded" : "confirmed";
	if (input.value !== undefined) f.value = input.value;
	f.evidence.push({
		source_type:
			input.decision === "correct" ? "user_correction" : input.decision,
		at: new Date().toISOString(),
		subject: r.id,
		path: f.field_id,
		version: String(f.revision),
		scope: "owner",
		source_id,
		reason: input.reason,
	});
	if (proposal ? input.decision !== "reject" : input.decision !== "confirm")
		invalidate(s, id);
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
		if (s.collection && field.id === "rate")
			check(typeof value === "number" && value >= 0 && value <= 1, 422);
		const old = r.facts.find((f) => f.field_id === field_id);
		if (old) {
			check(!messageId && !old.proposal && !old.dependencies.length, 403);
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
					subject: r.id,
					path: field_id,
					version: "1",
					scope: "owner",
					at: new Date().toISOString(),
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
