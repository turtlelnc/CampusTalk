import { test, expect } from "vitest";
import { createServer } from "node:http";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import request from "supertest";
import { createEdge } from "../src/gateway.js";
test("HTTPS gateway isolates origins, enforces authentication and consumes handoffs once", async () => {
	const token = randomBytes(32).toString("hex");
	let forwarded = "";
	const api = createServer((req, res) => {
		forwarded = String(req.headers["x-forwarded-for"] ?? "");
		if (req.url === "/api/v1/auth/login") {
			res.setHeader(
				"Set-Cookie",
				"ct=" + token + "; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800000",
			);
			res.end("{}");
			return;
		}
		if (
			req.url === "/api/v1/workbenches/MC" &&
			req.headers.cookie === "ct=" + token
		) {
			res.end(
				JSON.stringify({ ok: true, data: { url: "http://127.0.0.1:8798" } }),
			);
			return;
		}
		res.statusCode = req.headers.cookie === "ct=" + token ? 200 : 401;
		res.end("{}");
	});
	api.listen(0, "127.0.0.1");
	await once(api, "listening");
	try {
		Object.assign(process.env, {
			PORT: String((api.address() as { port: number }).port),
			DATABASE_URL: "mysql://localhost/campustalk_test",
			FRONTEND_ORIGIN: "http://127.0.0.1:5183",
			APP_SECRET: token,
			ENCRYPTION_KEY: randomBytes(32).toString("hex"),
		});
		const root = "campustalk.cc.cd",
			headers = {
				Host: root,
				"X-Forwarded-Proto": "https",
				"Sec-Fetch-Site": "same-origin",
				Cookie: "__Host-ct=" + token,
			};
		const client = request(createEdge("tests", true));
		await request(createEdge("tests", false))
			.get("/_open/MC")
			.set(headers)
			.expect(503);
		await client
			.get("/")
			.set(headers)
			.set("Host", "unknown.invalid")
			.expect(404);
		await client
			.post("/api/v1/auth/login")
			.set(headers)
			.set("Origin", "https://untrusted.invalid")
			.expect(403);
		const login = await client
			.post("/api/v1/auth/login")
			.set(headers)
			.set("Origin", "https://campustalk.cc.cd")
			.set("Cookie", "")
			.set("cf-connecting-ip", "203.0.113.9")
			.send({});
		expect(login.headers["set-cookie"][0]).toContain("__Host-ct=" + token);
		expect(login.headers["set-cookie"][0]).toContain(
			"HttpOnly; Secure; SameSite=Strict",
		);
		expect(forwarded).toBe("203.0.113.9");
		const launch = await client
			.post("/api/v1/workbenches/MC")
			.set(headers)
			.set("Origin", "https://campustalk.cc.cd")
			.send({});
		expect(launch.body.data.url).toBe("https://campustalk.cc.cd/_open/MC");
		await client.get("/_open/MC").set(headers).set("Cookie", "").expect(403);
		await client
			.get("/_open/MC")
			.set(headers)
			.set("Cookie", "__Host-ct=" + "0".repeat(64))
			.expect(401);
		const r = await client.get("/_open/MC").set(headers).expect(303);
		const target = new URL(r.headers.location);
		expect(target.hostname).toBe("mc." + root);
		expect(target.href).not.toContain(token);
		const enter = (host: string) =>
			client.get(target.pathname).set(headers).set("Host", host);
		await enter("msh." + root).expect(403);
		const result = await enter(target.hostname).expect(303);
		expect(result.headers["set-cookie"][0]).toContain(
			"HttpOnly; Secure; SameSite=Strict",
		);
		await enter(target.hostname).expect(403);
	} finally {
		api.closeAllConnections();
		api.close();
	}
});
