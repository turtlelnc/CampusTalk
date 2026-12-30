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
