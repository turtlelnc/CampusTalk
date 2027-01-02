import { createAccount } from "./school.js";
import { readiness } from "./operations.js";
import express, { type ErrorRequestHandler } from "express";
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
	secrets,
} from "./core.js";
import * as c from "./shared.js";
import { routes, ok, fail } from "./http/routes.js";
import { schoolRoutes } from "./http/school.js";
import { filesRoutes } from "./http/files.js";
import { tasksRoutes } from "./http/tasks.js";
import { catalogRoutes } from "./http/catalog.js";
import { spacesRoutes } from "./http/spaces.js";
import { learningRoutes } from "./http/learning.js";
import { relayRoutes } from "./http/relay.js";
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
	const ready = readiness(() => db.$queryRaw`SELECT 1`);
	router.get("/health", async (_req, res) => {
		check(await ready(), 503);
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
		permit(session.user, session.user.role === "PARENT" ? "family:read:bound" : "tasks:read:own");
		res.locals.user = session.user;
		res.locals.hash = hash;
		next();
	});
	router.param("id", (_req, _res, next, id) => {
		c.id.parse(id);
		next();
	});
	const apiRoutes = routes(router);
	const { route } = apiRoutes;
	route("get", "/auth/me", profile);
	route("post", "/auth/logout", async (_u, _id, _req, res) => {
		await db.session.deleteMany({ where: { hash: res.locals.hash } });
		res.clearCookie("ct", cookie);
		return {};
	});
	learningRoutes(apiRoutes);
	// Family accounts have no general assistant, connectors, files or class routes.
	router.use((_req, res, next) => {
		check(res.locals.user.role !== "PARENT", 403);
		next();
	});
	schoolRoutes(apiRoutes);
	catalogRoutes(apiRoutes);
	tasksRoutes(apiRoutes);
	spacesRoutes(apiRoutes);
	relayRoutes(apiRoutes);
	filesRoutes(apiRoutes);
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
