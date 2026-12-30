import { type Routes, page, fail } from "./routes.js";
import {
	choices,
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
}
