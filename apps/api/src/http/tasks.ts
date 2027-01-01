import { type Routes, page, snapshot, type Handler } from "./routes.js";
import * as c from "../shared.js";
import { submit, cancel } from "../runtime.js";
import { decide, revise } from "../approval.js";
import { check, create, db, expose, get, save, lockDocument } from "../core.js";
import { stream, terminalStates, state } from "../events.js";

export function tasksRoutes({ route }: Routes) {
	for (const kind of ["session", "task", "space"]) {
		route("get", `/${kind}s`, async (u, _id, req) => {
			const rows = await db.document.findMany({
				where: { owner: u.id, kind },
				omit: { bytes: true },
				orderBy: [{ created: "desc" }, { id: "desc" }],
			});
			return page(
				req,
				rows
					.filter((r) => !(r.body as { deleted?: boolean }).deleted)
					.map((r) =>
						kind === "space"
							? {
									id: r.id,
									name: (r.body as { title: string }).title,
									title: (r.body as { title: string }).title,
									revision: r.revision,
								}
							: snapshot(r),
					),
			);
		});
		route("get", `/${kind}s/:id`, async (u, id) => {
			const r = await get(db, u.id, kind, id);
			check(!(r.body as { deleted?: boolean }).deleted, 404);
			return snapshot(r);
		});
	}
	route("post", "/sessions", async (u, _id, req) =>
		expose(await create(db, u.id, "session", c.titleBody.parse(req.body))),
	);
	route("patch", "/sessions/:id", async (u, id, req) => {
		const b = c.rename.parse(req.body),
			r = await get(db, u.id, "session", id);
		check(
			!(r.body as { deleted?: boolean }).deleted &&
				b.expected_revision === r.revision,
		);
		await save(db, r, { title: b.title });
		return snapshot(r);
	});
	route("delete", "/sessions/:id", async (u, id) => {
		return db.$transaction(async (tx) => {
			await lockDocument(tx, u.id, id);
			const r = await get(tx, u.id, "session", id);
			const active = await tx.document.findFirst({
				where: {
					owner: u.id,
					kind: "task",
					parent: id,
					NOT: {
						OR: terminalStates.map((status) => ({
							body: { path: "$.status", equals: status },
						})),
					},
				},
				select: { id: true },
			});
			check(!active);
			await save(tx, r, { deleted: true });
			return {};
		});
	});
	const children =
		(kind: string, parent: string): Handler =>
		async (u, id, req) => {
			const r = await get(db, u.id, parent, id);
			check(!(r.body as { deleted?: boolean }).deleted, 404);
			const rows = await db.document.findMany({
				where: { owner: u.id, parent: id, kind },
				orderBy: [{ created: "asc" }, { id: "asc" }],
			});
			return page(
				req,
				rows
					.filter(
						(x) =>
							kind !== "approval" ||
							(x.body as { status: string }).status === "pending",
					)
					.map(expose),
			);
		};
	route("get", "/sessions/:id/messages", children("message", "session"));
	route("get", "/tasks/:id/approvals", children("approval", "task"));
	route(
		"post",
		"/sessions/:id/messages",
		(u, id, req) =>
			submit(u, req.body, id, undefined, req.get("Accept-Language")),
		202,
	);
	route(
		"post",
		"/tasks",
		(u, _id, req) =>
			submit(u, req.body, undefined, undefined, req.get("Accept-Language")),
		202,
	);
	route(
		"post",
		"/tasks/:id/messages",
		async (u, id, req) =>
			submit(
				u,
				req.body,
				(await get(db, u.id, "task", id)).parent,
				id,
				req.get("Accept-Language"),
			),
		202,
	);
	route(
		"post",
		"/clarifications/:id/answer",
		async (u, id, req) => {
			const p = await get(db, u.id, "clarification", id),
				r = await get(db, u.id, "task", p.parent);
			return submit(
				u,
				{
					...("answer" in c.answer.parse(req.body)
						? { content: req.body.answer, client_message_id: id }
						: req.body),
					model_id: state(r).model_id,
				},
				r.parent,
				r.id,
				req.get("Accept-Language"),
			);
		},
		202,
	);
	route("get", "/tasks/:id/events", (u, id, req, res) =>
		stream(req, res, u.id, id, res.locals.hash),
	);
	route("post", "/tasks/:id/cancel", (u, id) => cancel(u.id, id));
	route("patch", "/tasks/:id/drafts/:draftId", (u, id, req) =>
		revise(u, id, c.id.parse(req.params.draftId), req.body),
	);
	for (const path of ["/approvals/:id", "/approvals/:id/decision"])
		route("post", path, (u, id, req) => decide(u, id, req.body));
}
