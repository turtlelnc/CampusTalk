import * as c from "../shared.js";
import { type Routes, page } from "./routes.js";
import { blank } from "../space.js";
import { locate, mutate } from "../intelligence.js";
import { send, stream } from "../events.js";
import { create, db, get, check, expose } from "../core.js";
function values(r: import("../space.js").Space["records"][number]) {
	return {
		...r,
		values: Object.fromEntries(
			r.facts
				.filter((f) => f.status === "confirmed")
				.map((f) => [f.field_id, f.value]),
		),
	};
}

export function spacesRoutes({ route }: Routes) {
	route("get", "/spaces/:id/events", (u, id, req, res) =>
		stream(req, res, u.id, id, res.locals.hash, "space"),
	);
	route("post", "/spaces", async (u, _id, req) =>
		expose(
			await create(db, u.id, "space", blank(c.titleBody.parse(req.body).title)),
		),
	);
	for (const kind of ["schemas", "records", "views", "pending"] as const)
		route("get", `/spaces/:id/${kind}`, async (u, id, req) => {
			const { s } = await locate(db, u.id, "space", id);
			return page(
				req,
				kind === "pending"
					? s.records.flatMap((r) =>
							r.facts.filter(
								(f) =>
									!!f.proposal || ["pending", "conflicted"].includes(f.status),
							),
						)
					: kind === "records"
						? s.records.map(values)
						: s[kind],
			);
		});
	for (const path of ["/views/:id", "/views/:id/data"])
		route("get", path, async (u, id, req) => {
			const { s } = await locate(db, u.id, "view", id),
				v = s.views.find((x) => x.id === id);
			check(v, 404);
			return path.endsWith("/data")
				? page(
						req,
						s.records
							.filter((r) => r.schema_id === v.schema_id)
							.map((r) =>
								values({
									...r,
									facts: r.facts.filter((f) =>
										v.columns.some((k) => k.field_id === f.field_id),
									),
								}),
							),
					)
				: v;
		});
	route("get", "/facts/:id/history", async (u, id, req) => {
		const { s } = await locate(db, u.id, "fact", id);
		return page(
			req,
			s.versions
				.filter((f) => f.id === id)
				.map((f) => ({ ...f, id: `${f.id}_${f.revision}`, fact_id: id })),
		);
	});
	for (const [path, kind] of Object.entries({
		"/spaces/:id/schemas": "space:schema",
		"/spaces/:id/review": "space:review",
		"/spaces/:id/views": "space:view",
		"/schemas/:id": "schema",
		"/views/:id": "view",
		"/views/:id/actions": "view:action",
		"/facts/:id/resolve": "fact",
	})) {
		route(
			["schema", "view"].includes(kind) ? "patch" : "post",
			path,
			(u, id, req) =>
				mutate(u.id, kind, id, req.body, async (tx, task, type, data) =>
					send(tx, await get(tx, u.id, "task", task), type, data),
				),
		);
	}
}
