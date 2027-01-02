import { rateLimit } from "express-rate-limit";
import { id } from "../shared.js";
import { type Routes, fail } from "./routes.js";
import {
	home,
	invite,
	accept,
	revoke,
	newAccount,
} from "../learning/boundary.js";
import { preview, publish, loadHomework } from "../learning/once.js";
import { loadFeed, acknowledge, activity, ask } from "../learning/feed.js";

export function learningRoutes({ route, router }: Routes) {
	router.post(
		["/learning/accounts", "/learning/accept", "/classes/:id/learning/invite"],
		rateLimit({
			limit: 20,
			windowMs: 60000,
			handler: (_req, res) => fail(res, 429, "RATE_LIMITED"),
		}),
	);
	route("get", "/learning/workspace", (u) => home(u));
	route("post", "/learning/accounts", (u, _id, r) => newAccount(u, r.body));
	route("post", "/learning/accept", (u, _id, r) => accept(u, r.body));
	route("post", "/learning/links/:id/revoke", (u, key, r) =>
		revoke(u, key, r.body),
	);
	const path = "/classes/:id/learning";
	route("get", path, (u, key, r) => loadFeed(u, key, r.query));
	route("get", path + "/homework", (u, key, r) =>
		loadHomework(u, key, r.query),
	);
	route("post", path + "/invite", (u, key, r) => invite(u, key, r.body));
	route("post", path + "/preview", (u, key, r) => preview(u, key, r.body));
	route("post", path + "/publish", (u, key, r) => publish(u, key, r.body));
	route("post", path + "/ask", (u, key, r) => ask(u, key, r.body));
	route("post", path + "/:eventId/actions", (u, key, r) =>
		activity(u, key, id.parse(r.params.eventId), r.body),
	);
	route("post", path + "/:eventId/read", (u, key, r) =>
		acknowledge(u, key, id.parse(r.params.eventId), r.body),
	);
}
