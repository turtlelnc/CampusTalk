import { contextFor, traceToolAllowed } from "../trace.js";
import { scope } from "../campus.js";
import { permissions } from "../core.js";
import { type Routes, page, fail } from "./routes.js";
import {
	choices,
	shareModel,
	schoolDefault,
	configureModel,
	personalModels,
	testModel,
	removeModel,
} from "../personal-models.js";
import { rateLimit } from "express-rate-limit";
import * as c from "../shared.js";
import { providers } from "../provider.js";
import { allowed } from "../tools.js";
import { db, check } from "../core.js";
import type { User } from "@prisma/client";

export function catalogRoutes({ route, router }: Routes) {
	route("get", "/capabilities", () => ({
		events: c.event.shape.type.options,
		views: c.view.shape.type.options,
		reasoning_effort: [],
		attachments: true,
	}));
	route("get", "/model-providers", () => ({ items: choices() }));
	route("post", "/models/:id/share", (u, id, req) =>
		shareModel(u, id, req.body),
	);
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
		const shared = await schoolDefault(u.schoolId);
		const admin = u.role === "SCHOOL_ADMIN";
		const grant = admin
			? await db.document.findFirst({
					where: { owner: u.id, kind: "school-default", parent: u.schoolId },
				})
			: null;
		return page(req, [
			...(shared
				? [
						{
							id: "school-default",
							name: "学校助手",
							configured: true,
							capabilities: shared.config.capabilities,
						},
					]
				: []),
			...(await personalModels(u.id)).map((item) =>
				admin
					? {
							...item,
							shared: item.id === shared?.row.id,
							grant_revision: grant?.revision ?? 0,
						}
					: item,
			),
			...[...providers]
				.sort(
					(a, b) =>
						Number(configs.some((x) => x.provider === b)) -
							Number(configs.some((x) => x.provider === a)) ||
						Number(b === "deepseek") - Number(a === "deepseek"),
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
				reason: !process.env[id + "_BASE_URL"]
					? "unconfigured"
					: !links.some((x) => x.system === id)
						? "unlinked"
						: "linked",
				status:
					permissions(u.role).includes(
						id === "MSH" ? "homework:read" : "moralscore:read",
					) &&
					process.env[id + "_BASE_URL"] &&
					links.some(
						(x) =>
							x.system === id &&
							scope
								.parse(x.externalScope)
								.classes.some((g) => id === "MC" || g.assignments.length),
					)
						? "configured"
						: "disconnected",
			})),
		);
	});
	const tools = async (u: User) => {
		const ctx = await contextFor(u);
		return allowed(u)
			.filter((t) => traceToolAllowed(t.name, ctx.scopes, ctx.history))
			.map(({ input: _, ...rest }) => rest);
	};
	route("get", "/tools", async (u, _id, req) => page(req, await tools(u)));
	route("get", "/tools/:id", async (u, id) => {
		const t = (await tools(u)).find((x) => x.id === id);
		check(t, 404);
		return t;
	});
}
