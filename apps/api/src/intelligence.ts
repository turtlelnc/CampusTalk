import { send } from "./events.js";
import * as c from "./shared.js";
import {
	check,
	uid,
	create,
	get,
	save,
	db,
	audit,
	hash,
	type Tx,
} from "./core.js";
import {
	register,
	defineView,
	resolveFact,
	invalidate,
	applyAction,
	find,
	type Schema,
	type View,
	type Space,
} from "./space.js";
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
		if (kind === "space:review") {
			const input = c.reviewChange.parse(body);
			check(row.revision === input.expected_revision);
			if (input.decision === "restore") {
				const record = find(s.archived ?? [], input.id);
				check(
					record.facts.every((f) =>
						f.dependencies.every((d) =>
							s.records.some((r) =>
								r.facts.some((x) => x.id === d && x.status === "confirmed"),
							),
						),
					),
				);
				s.archived = s.archived?.filter((r) => r !== record);
				record.revision++;
				s.records.push(record);
			} else {
				const proposal = find(s.changes ?? [], input.id);
				s.changes = s.changes?.filter((x) => x !== proposal);
				if (input.decision === "confirm") {
					if (proposal.type === "archive") {
						const record = find(s.records, proposal.record_id);
						check(record.revision === proposal.record_revision);
						for (const f of record.facts) invalidate(s, f.id);
						s.archived ??= [];
						s.archived.push(record);
						s.records = s.records.filter((r) => r !== record);
					} else {
						const old = find(s.schemas, proposal.schema_id);
						check(old.version === proposal.schema_version);
						const { id: _, version: __, space_id: ___, ...definition } = old;
						const schema = register(
							s,
							id,
							{ ...definition, fields: [...old.fields, proposal.field] },
							old.id,
						);
						for (const v of s.views)
							if (v.schema_id === schema.id && v.type === "table")
								v.columns.push({
									field_id: proposal.field.id,
									label: proposal.field.label,
								});
						type = "schema.updated";
					}
				}
			}
			await audit(tx, owner, id, "review." + input.decision, { id: input.id });
			result = { id, revision: row.revision + 1 };
			if (type === "schema.updated") {
				const added = s.schemas.at(-1);
				check(added);
				result = added;
			}
		} else if (kind === "space:schema" || kind === "schema") {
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
			const input = c.resolve.parse(body);
			const record = s.records.find((r) => r.facts.some((f) => f.id === id));
			check(record, 404);
			if (input.related) {
				check(input.decision === "confirm" || input.decision === "undo", 422);
				for (const item of [
					{ id, expected_revision: input.expected_revision },
					...input.related,
				]) {
					const f = find(record.facts, item.id);
					check(
						f.kind === "fact" &&
							!f.proposal &&
							(input.decision === "undo"
								? f.status === "confirmed"
								: f.status === "pending"),
					);
				}
				for (const item of input.related)
					resolveFact(
						s,
						item.id,
						{
							decision: input.decision,
							expected_revision: item.expected_revision,
						},
						uid(),
					);
			}
			result = resolveFact(s, id, input, uid());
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
