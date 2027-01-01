import { rateLimit } from "express-rate-limit";
import { traceView, changeTrace, readConnector } from "../trace.js";
import { catalog } from "../connectors.js";
import { type Routes, ok, fail } from "./routes.js";
import { createAccount, membership, invite, bind } from "../school.js";
import multer from "multer";
import { z } from "zod";
import * as c from "../shared.js";
import { preview, confirm } from "../teachers.js";
import { launch, enroll } from "../workbench.js";
import type { Request } from "express";
import type { User } from "@prisma/client";
import { db, check } from "../core.js";

export function schoolRoutes({ route, router }: Routes) {
	route("get", "/trace", (u) => traceView(u));
	route("post", "/trace/action", (u, _id, req) => changeTrace(u, req.body));
	router.post(
		"/trace/catalog",
		rateLimit({
			limit: 12,
			windowMs: 60000,
			handler: (_req, res) => fail(res, 429, "RATE_LIMITED"),
		}),
	);
	route("post", "/trace/catalog", (_u, _id, req) =>
		catalog(
			z.strictObject({ source: z.url().max(400) }).parse(req.body).source,
		),
	);
	route("post", "/trace/read", (u, _id, req) =>
		readConnector(u, c.connectorKind.parse(req.body.kind)),
	);
	route("get", "/school", (user, _id, _req, res) =>
		membership(user, (expiry) => res.set("X-Invite-Expires", expiry)),
	);
	router.post(
		"/school/imports",
		multer({
			limits: { fileSize: 1048576, files: 1, fields: 1, fieldSize: 100 },
		}).single("file"),
		async (req, res) => {
			check(req.file, 422, "INVALID_WORKBOOK");
			check(
				req.file.originalname.toLowerCase().endsWith(".xlsx"),
				422,
				"INVALID_WORKBOOK",
			);
			const { model } = z
				.strictObject({ model: c.id.optional() })
				.parse(req.body);
			ok(res, await preview(res.locals.user, req.file.buffer, model));
		},
	);
	route("post", "/school/imports/:id/confirm", confirmImport);
	function confirmImport(user: User, id: string, req: Request) {
		return confirm(user, id, req.body);
	}
	route("post", "/school/teachers", async (u, _id, req) => {
		check((await membership(u)).admin, 403);
		const fields = c.account.parse(req.body);
		const teacher = await createAccount({ ...fields, kind: "teacher" }, u);
		await enroll(teacher);
		return { username: teacher.username };
	});
	route("post", "/school/invite", invite);
	route("post", "/school/bind", async (u, _id, req) => {
		const result = await bind(u, req.body);
		await enroll(await db.user.findUniqueOrThrow({ where: { id: u.id } }));
		return result;
	});
	route("post", "/workbenches/:id", (u, id, req) => {
		z.strictObject({}).parse(req.body);
		return launch(u, id);
	});
}
