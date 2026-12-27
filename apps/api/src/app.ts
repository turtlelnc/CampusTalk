import {
	choices,
	configureModel,
	personalModels,
	testModel,
	removeModel,
} from "./personal-models.js";
import { createAccount, membership, invite, bind } from "./school.js";
import express, {
	type Request,
	type Response,
	type ErrorRequestHandler,
} from "express";
import { randomBytes } from "node:crypto";
import { parse } from "cookie";
import { rateLimit } from "express-rate-limit";
import helmet from "helmet";
import multer from "multer";
import { z } from "zod";
import { Prisma, type User } from "@prisma/client";
import {
	db,
	uid,
	authenticate,
	digest,
	permissions,
	permit,
	Failure,
	check,
	create,
	get,
	save,
	expose,
	secrets,
	json,
} from "./core.js";
import * as c from "./shared.js";
import { blank, locate, mutate } from "./intelligence.js";
import { providers } from "./provider.js";
import { allowed } from "./tools.js";
import { submit, cancel } from "./runtime.js";
import { send, state, stream, terminal } from "./events.js";
import { decide, revise } from "./approval.js";
import { preview, confirm } from "./teachers.js";
import { launch, enroll } from "./workbench.js";
const errors: Record<number, string> = {
	400: "请求格式错误",
	401: "请重新登录",
	403: "没有访问权限",
	404: "资源不存在",
	409: "状态或版本冲突",
	410: "请重新加载快照",
	413: "文件过大",
	422: "参数校验失败",
	429: "请求过于频繁",
	500: "服务器异常",
	502: "上游异常，请核实执行状态",
	503: "服务未配置或暂不可用",
	504: "请求超时",
};
function fail(res: Response, status: number, code: string) {
	res.status(status).json({
		ok: false,
		...res.locals.ids,
		error: {
			code,
			message:
				code === "INVALID_WORKBOOK"
					? "请上传含账号列的 .xlsx 表格，最多 50 名教师，不含公式"
					: code === "DUPLICATE_TEACHER"
						? "表中账号重复或已被注册，请核对"
						: code === "SCHOOL_NOT_LINKED"
							? "请先绑定已接入工作台的学校"
							: code === "INVALID_INVITE"
								? "邀请码无效、已使用或已过期"
								: errors[status],
			retryable: status === 429,
		},
	});
}
function page(req: Request, items: object[]) {
	const { cursor, limit } = z
		.strictObject({
			limit: z.coerce.number().int().min(1).max(100).default(50),
			cursor: c.id.optional(),
		})
		.parse(req.query);
	const index = cursor
		? items.findIndex((x) => (x as { id: string }).id === cursor) + 1
		: 0;
	check(!cursor || index > 0, 400);
	const rows = items.slice(index, index + limit);
	return {
		items: rows,
		next_cursor:
			index + limit < items.length ? (rows.at(-1) as { id: string }).id : null,
	};
}
function snapshot(r: Parameters<typeof expose>[0]) {
	const data = expose(r),
		s = r.body as unknown as import("./events.js").State;
	if (r.kind === "task")
		return {
			...data,
			last_seq: s.seq,
			runtime_status: s.status,
			status:
				s.session_protocol && s.status === "awaiting_approval"
					? "waiting_approval"
					: s.status,
		};
	if (r.kind === "space")
		return { ...data, name: (r.body as { title: string }).title };
	return data;
}
function values(r: import("./intelligence.js").Space["records"][number]) {
	return {
		...r,
		values: Object.fromEntries(
			r.facts
				.filter((f) => f.status === "confirmed")
				.map((f) => [f.field_id, f.value]),
		),
	};
}
function profile(u: User) {
	return {
		id: u.id,
		username: u.username,
		name: u.username,
		role: u.role,
		schoolId: u.schoolId,
		permissions: permissions(u.role),
	};
}
function ok(res: Response, data: unknown, status = 200) {
	res.status(status).json({ ok: true, ...res.locals.ids, data });
}
export function app() {
	const api = express(),
		router = express.Router(),
		origin = secrets().FRONTEND_ORIGIN,
		secure = process.env.NODE_ENV === "production";
	check(
		new URL(origin).origin === origin &&
			(!secure || origin.startsWith("https://")),
		503,
	);
	const cookie = {
		httpOnly: true,
		sameSite: "strict" as const,
		secure,
		path: "/",
	};
	api.disable("x-powered-by");
	// Only accept forwarded client addresses from the local HTTPS gateway.
	api.set("trust proxy", "loopback");
	api.use(helmet());
	api.use((req, res, next) => {
		const requestId = uid();
		res.locals.ids = { requestId, request_id: requestId };
		res.set("Cache-Control", "no-store");
		const from = req.get("Origin");
		if (from) check(from === origin, 403);
		res.vary("Origin");
		res.set({
			"Access-Control-Allow-Origin": origin,
			"Access-Control-Allow-Credentials": "true",
			"Access-Control-Allow-Headers":
				"Content-Type, X-CampusTalk, X-Requested-With, X-CSRF-Token, Last-Event-ID",
			"Access-Control-Allow-Methods": "GET,POST,PATCH,DELETE,OPTIONS",
		});
		if (req.method === "OPTIONS") {
			res.sendStatus(204);
			return;
		}
		if (!["GET", "HEAD"].includes(req.method))
			check(
				from === origin &&
					(req.get("X-CampusTalk") === "1" ||
						req.get("X-Requested-With") === "CampusTalk"),
				403,
			);
		next();
	});
	api.use(express.json({ limit: "128kb" }));
	api.use("/api/v1", router);
	router.get("/health", async (_req, res) => {
		await db.$queryRaw`SELECT 1`;
		ok(res, { status: "ok" });
	});
	const accessLimit = rateLimit({
		limit: 10,
		windowMs: 60000,
		handler: (_req, res) => fail(res, 429, "RATE_LIMITED"),
	});
	for (const path of ["/auth/login", "/auth/register"])
		router.post(path, accessLimit, async (req, res) => {
			const user =
				path === "/auth/register"
					? await createAccount(req.body)
					: await login(req.body);
			const token = randomBytes(32).toString("hex");
			await db.session.create({
				data: {
					owner: user.id,
					hash: digest(token),
					expires: new Date(Date.now() + 28800000),
				},
			});
			res.cookie("ct", token, { ...cookie, maxAge: 28800000 });
			ok(res, profile(user));
		});
	function login(body: unknown) {
		const b = c.login.parse(body);
		return authenticate(b.username, b.password);
	}
	router.post(
		[
			"/school/bind",
			"/school/teachers",
			"/school/imports",
			"/school/imports/:id/confirm",
		],
		rateLimit({
			limit: 20,
			windowMs: 60000,
			handler: (_req, res) => fail(res, 429, "RATE_LIMITED"),
		}),
	);
	router.use(async (req, res, next) => {
		const hash = digest(parse(req.headers.cookie ?? "").ct ?? "");
		const session = await db.session.findFirst({
			where: { hash, expires: { gt: new Date() } },
			include: { user: true },
		});
		check(session?.user.active, 401);
		permit(session.user, "tasks:read:own");
		res.locals.user = session.user;
		res.locals.hash = hash;
		next();
	});
	router.param("id", (_req, _res, next, id) => {
		c.id.parse(id);
		next();
	});
	type Handler = (u: User, id: string, req: Request, res: Response) => unknown;
	function route(
		method: "get" | "post" | "patch" | "delete",
		path: string,
		fn: Handler,
		status = 200,
	) {
		router[method](path, async (req, res) => {
			const data = await fn(
				res.locals.user,
				String(req.params.id ?? ""),
				req,
				res,
			);
			if (!res.headersSent) ok(res, data, status);
		});
	}
	route("get", "/auth/me", profile);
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
	route("post", "/auth/logout", async (_u, _id, _req, res) => {
		await db.session.deleteMany({ where: { hash: res.locals.hash } });
		res.clearCookie("ct", cookie);
		return {};
	});
	route("get", "/capabilities", () => ({
		events: c.event.shape.type.options,
		views: c.view.shape.type.options,
		reasoning_effort: [],
		attachments: true,
	}));
	route("get", "/model-providers", () => ({ items: choices() }));
	route("post", "/models", (u, _id, req) => configureModel(u.id, req.body));
	router.post(
		"/models/:id/test",
		rateLimit({
			limit: 10,
			windowMs: 60000,
			handler: (_req, res) => fail(res, 429, "RATE_LIMITED"),
		}),
	);
	route("post", "/models/:id/test", (u, id) => testModel(u.id, id));
	route("post", "/models/:id/remove", (u, id, req) =>
		removeModel(u.id, id, req.body),
	);
	route("get", "/models", async (u, _id, req) => {
		const configs = await db.modelConfig.findMany();
		return page(req, [
			...(await personalModels(u.id)),
			...[...providers]
				.sort(
					(a, b) =>
						Number(configs.some((x) => x.provider === b)) -
						Number(configs.some((x) => x.provider === a)),
				)
				.map((id) => {
					const cfg = configs.find((m) => m.provider === id);
					return {
						id,
						name: cfg?.model ?? `${id}（未连接）`,
						configured: !!cfg,
						model: cfg?.model,
						capabilities: cfg?.capabilities,
					};
				}),
		]);
	});
	route("get", "/integrations", async (u, _id, req) => {
		const links = await db.identity.findMany({
			where: { owner: u.id, schoolId: u.schoolId },
		});
		return page(
			req,
			["MSH", "MC"].map((id) => ({
				name: id,
				id,
				status:
					process.env[`${id}_BASE_URL`] && links.some((x) => x.system === id)
						? "configured"
						: "disconnected",
			})),
		);
	});
	const tools = (u: User) => allowed(u).map(({ input: _, ...rest }) => rest);
	route("get", "/tools", (u, _id, req) => page(req, tools(u)));
	route("get", "/tools/:id", (u, id) => {
		const t = tools(u).find((x) => x.id === id);
		check(t, 404);
		return t;
	});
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
		const r = await get(db, u.id, "session", id);
		const tasks = await db.document.findMany({
			where: { owner: u.id, kind: "task", parent: id },
		});
		check(tasks.every((t) => terminal(state(t).status)));
		await save(db, r, { deleted: true });
		return {};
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
		(u, id, req) => submit(u, req.body, id),
		202,
	);
	route("post", "/tasks", (u, _id, req) => submit(u, req.body), 202);
	route(
		"post",
		"/tasks/:id/messages",
		async (u, id, req) =>
			submit(u, req.body, (await get(db, u.id, "task", id)).parent, id),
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
			);
		},
		202,
	);
	route("get", "/spaces/:id/events", (u, id, req, res) =>
		stream(req, res, u.id, id, res.locals.hash, "space"),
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
							r.facts.filter((f) =>
								["pending", "conflicted"].includes(f.status),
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
	router.post(
		"/files",
		multer({ limits: { fileSize: 2097152, files: 1, fields: 0 } }).single(
			"file",
		),
		async (req, res) => {
			check(req.file, 422);
			const row = await db.document.create({
				data: {
					owner: res.locals.user.id,
					kind: "file",
					bytes: new Uint8Array(req.file.buffer),
					body: json({ name: req.file.originalname, size: req.file.size }),
				},
			});
			ok(res, expose(row));
		},
	);
	route("get", "/files/:id", async (u, id) =>
		expose(await get(db, u.id, "file", id)),
	);
	route("get", "/files/:id/content", async (u, id, _req, res) => {
		const row = await get(db, u.id, "file", id);
		check(row.bytes, 404);
		res
			.attachment(`${id}.bin`)
			.type("application/octet-stream")
			.send(Buffer.from(row.bytes));
	});
	route("delete", "/files/:id", async (u, id) => {
		const r = await get(db, u.id, "file", id);
		await db.document.delete({ where: { id: r.id } });
		return {};
	});
	api.use((_req, res) => fail(res, 404, "NOT_FOUND"));
	const handler: ErrorRequestHandler = (err, _req, res, _next) => {
		if (res.headersSent) {
			res.end();
			return;
		}
		if (err instanceof Failure) return fail(res, err.status, err.code);
		if (err instanceof z.ZodError) return fail(res, 422, "VALIDATION_FAILED");
		if (
			err instanceof Prisma.PrismaClientKnownRequestError &&
			["P2002", "P2034"].includes(err.code)
		)
			return fail(res, 409, "CONFLICT");
		if (err instanceof multer.MulterError || err.status === 413)
			return fail(res, 413, "TOO_LARGE");
		if (err.status === 400) return fail(res, 400, "INVALID_REQUEST");
		fail(res, 500, "INTERNAL_ERROR");
	};
	api.use(handler);
	return api;
}
