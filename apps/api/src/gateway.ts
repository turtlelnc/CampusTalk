import { randomBytes } from "node:crypto";
import { request as upstream } from "node:http";
import { isIP } from "node:net";

import express from "express";
import { parse } from "cookie";
import { open, seal, secrets } from "./core.js";

const domain = "campustalk.cc.cd",
	site = "https://" + domain;
export function createEdge(assets: string, workbenches: boolean) {
	const local = secrets().FRONTEND_ORIGIN;
	if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(local))
		throw Error("Expected local gateway");
	const services = new Map([
		[domain, Number(process.env.PORT)],
		["msh." + domain, 8797],
		["mc." + domain, 8798],
	]);
	const edge = express();
	edge.disable("x-powered-by");
	const handoffs = new Map<
		string,
		{ host: string; token: string; until: number }
	>();
	setInterval(() => {
		for (const [k, v] of handoffs) if (v.until < Date.now()) handoffs.delete(k);
	}, 15000).unref();
	const flags = {
		secure: true,
		httpOnly: true,
		sameSite: "strict" as const,
		path: "/",
		maxAge: 28800000,
	};
	edge.use(async (req, res, next) => {
		const host = req.headers.host ?? "",
			port = services.get(host);
		if (!port) return res.sendStatus(404);
		const root = host === domain;
		if (
			!workbenches &&
			(!root ||
				req.path.startsWith("/_open/") ||
				req.path.startsWith("/api/v1/workbenches/"))
		)
			return res.status(503).json({
				ok: false,
				request_id: randomBytes(16).toString("hex"),
				error: {
					code: "OFFLINE",
					message: "工作台尚未开放公网访问，请从本机进入。",
					retryable: false,
				},
			});
		const origin = "https://" + host;
		const from = req.get("Origin");
		res.set({
			"Cache-Control": "private, no-store",
			"Referrer-Policy": "no-referrer",
			"Strict-Transport-Security": "max-age=86400",
			"X-Content-Type-Options": "nosniff",
		});
		if (req.get("X-Forwarded-Proto") !== "https")
			return res.redirect(308, origin + "/");
		if (
			!req.url.startsWith("/") ||
			req.url.startsWith("//") ||
			req.path.includes("\\")
		)
			return res.sendStatus(400);
		if (
			(from && from !== origin) ||
			(!["GET", "HEAD"].includes(req.method) && from !== origin)
		)
			return res.sendStatus(403);
		const cookies = parse(req.headers.cookie ?? "");
		let token = cookies["__Host-ct"] ?? "";
		if (root) {
			const target = req.path.match(/^\/_open\/(MSH|MC)$/)?.[1];
			if (target && req.method === "GET") {
				if (
					!/^[a-f0-9]{64}$/.test(token) ||
					req.get("Sec-Fetch-Site") !== "same-origin"
				)
					return res.sendStatus(403);
				const authenticated = await fetch(
					"http://127.0.0.1:" + port + "/api/v1/auth/me",
					{
						headers: { cookie: "ct=" + token },
						redirect: "error",
						signal: AbortSignal.timeout(4000),
					},
				).catch(() => null);
				if (!authenticated?.ok) return res.sendStatus(401);
				await authenticated.body?.cancel();
				if (handoffs.size > 1000) return res.sendStatus(429);
				const nonce = randomBytes(32).toString("hex"),
					child = target.toLowerCase() + "." + domain;
				handoffs.set(nonce, { token, host: child, until: Date.now() + 15000 });
				return res.redirect(303, "https://" + child + "/_enter/" + nonce);
			}
			if (!req.path.startsWith("/api/v1/")) {
				res.set(
					"Content-Security-Policy",
					"default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; frame-src 'self' https://msh." +
						domain +
						" https://mc." +
						domain +
						"; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
				);
				return next();
			}
		} else {
			const nonce = req.path.match(/^\/_enter\/([0-9a-f]{64})$/)?.[1];
			if (nonce && req.method === "GET") {
				const entry = handoffs.get(nonce);
				if (!entry || entry.host !== host || entry.until < Date.now())
					return res.sendStatus(403);
				handoffs.delete(nonce);
				res.cookie(
					"__Host-workbench",
					seal(entry.token, "edge:" + host),
					flags,
				);
				return res.redirect(303, "/");
			}
			try {
				token = open(cookies["__Host-workbench"] ?? "", "edge:" + host);
			} catch {
				return res.sendStatus(401);
			}
			if (/^\/api\/campus/i.test(req.path)) return res.sendStatus(404);
		}
		const headers: Record<string, string> = {};
		const forwarded = req.get("cf-connecting-ip");
		headers["x-forwarded-for"] =
			forwarded && isIP(forwarded)
				? forwarded
				: (req.socket.remoteAddress ?? "");
		headers["x-forwarded-proto"] = "https";
		headers["x-forwarded-host"] = host;
		for (const field of [
			"accept",
			"content-type",
			"content-length",
			"range",
			"last-event-id",
			"x-requested-with",
			"x-campustalk",
			"x-csrf-token",
		]) {
			const value = req.get(field);
			if (value) headers[field] = value;
		}
		if (from) headers.origin = root ? local : "http://127.0.0.1:" + port;
		if (/^[a-f0-9]{64}$/.test(token)) headers.cookie = "ct=" + token;
		const proxy = upstream(
			{ host: "127.0.0.1", port, method: req.method, path: req.url, headers },
			(response) => {
				res.status(response.statusCode ?? 502);
				for (const field of [
					"content-type",
					"content-disposition",
					"content-range",
					"accept-ranges",
					"content-security-policy",
					"permissions-policy",
					"x-frame-options",
				]) {
					const value = response.headers[field];
					if (value) res.setHeader(field, value);
				}
				if (root) {
					for (const line of response.headers["set-cookie"] ?? []) {
						const match = line.match(/^ct=([a-f0-9]{64})?;/);
						if (match?.[1]) res.cookie("__Host-ct", match[1], flags);
						else if (match)
							res.clearCookie("__Host-ct", {
								secure: true,
								httpOnly: true,
								sameSite: "strict",
								path: "/",
							});
					}
					const app = req.path.match(/^\/api\/v1\/workbenches\/(MC|MSH)$/)?.[1];
					if (app && response.statusCode === 200) {
						let raw = "";
						response.setEncoding("utf8");
						response.on("data", (chunk) => {
							raw += chunk;
						});
						response.on("end", () => {
							try {
								const payload = JSON.parse(raw);
								payload.data.url = site + "/_open/" + app;
								res.json(payload);
							} catch {
								res.sendStatus(502);
							}
						});
						return;
					}
				}
				response.on("error", () => res.destroy());
				response.pipe(res);
			},
		);
		proxy.on("error", () => {
			if (!res.headersSent) res.sendStatus(502);
			else res.destroy();
		});
		res.on("close", () => proxy.destroy());
		req.pipe(proxy);
	});
	edge.use(
		express.static(assets, {
			dotfiles: "deny",
			cacheControl: false,
			redirect: false,
		}),
	);
	return edge;
}
