import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";
import request from "supertest";
import { expect, test, vi } from "vitest";
import { db } from "../src/core.js";
import { managedServer, readiness, trackOperation } from "../src/operations.js";
import { serverSettings } from "../src/operations-config.js";

const env = {
	NODE_ENV: "production",
	DATABASE_URL: "mysql://campus:fixture@127.0.0.1:3344/campustalk_test",
	APP_SECRET: randomBytes(32).toString("hex"),
	ENCRYPTION_KEY: randomBytes(32).toString("hex"),
	FRONTEND_ORIGIN: "https://campus.example",
};

test("production pool has finite defaults and preserves explicit limits", () => {
	const result = serverSettings({
		...env,
		DATABASE_URL: env.DATABASE_URL + "?connection_limit=3&sslaccept=strict",
		CT_BIND_HOST: "127.0.0.1",
	});
	expect(result.host).toBe("127.0.0.1");
	expect(Object.fromEntries(new URL(result.databaseUrl).searchParams)).toEqual({
		sslaccept: "strict",
		connection_limit: "3",
		pool_timeout: "5",
		connect_timeout: "5",
		socket_timeout: "30",
	});
	expect(serverSettings({ ...env, CT_SCHOOL_ID: "primary" }).host).toBe(
		"127.0.0.1",
	);
});

test.each([
	["APP_SECRET", env.ENCRYPTION_KEY],
	["ENCRYPTION_KEY", "short"],
	["NODE_ENV", "prod"],
	["PORT", "0"],
	["DATABASE_URL", "mysql://invalid:private-value@["],
	["DATABASE_URL", env.DATABASE_URL.replace("campus:", "root:")],
	["DATABASE_URL", env.DATABASE_URL.replace("campus:", "%72oot:")],
	["DATABASE_URL", env.DATABASE_URL + "?connection_limit=0"],
	["DATABASE_URL", env.DATABASE_URL + "?pool_timeout=1&pool_timeout=0"],
	["FRONTEND_ORIGIN", "https://campus.example/login"],
	["FRONTEND_ORIGIN", "http://campus.example"],
	["MSH_PUBLISH", "yes"],
	["OPENAI_API_KEY", "private-value"],
	[
		"CT_MODEL_URLS",
		"https://campus.example,https://token:private-value@example.org",
	],
	["CT_CONNECTOR_URLS", "https://campus.example/?token=private-value"],
])("rejects invalid %s without including its value", (name, value) => {
	let message = "";
	try {
		serverSettings({ ...env, [name]: value });
	} catch (error) {
		message = String(error);
	}
	expect(message).toContain(name);
	expect(message).not.toContain(value);
});

test("a stalled probe is shared even after its deadline, then recovers", async () => {
	let release = () => {};
	const blocked = new Promise<void>((resolve) => {
		release = resolve;
	});
	const query = vi.fn(async () => {}).mockReturnValueOnce(blocked);
	const ready = readiness(query, 20);
	const first = ready();
	expect(ready()).toBe(first);
	expect(await first).toBe(false);
	expect(await ready()).toBe(false);
	expect(query).toHaveBeenCalledTimes(1);
	release();
	await sleep(0);
	expect(await ready()).toBe(true);
	expect(query).toHaveBeenCalledTimes(2);
});

test("health returns sanitized 503 on MySQL failure and keeps the success envelope", async () => {
	for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
	const query = vi
		.spyOn(db, "$queryRaw")
		.mockRejectedValueOnce(new Error("database private-value"))
		.mockResolvedValueOnce([]);
	try {
		const { app } = await import("../src/app.js");
		const api = request(app());
		const bad = await api.get("/api/v1/health").expect(503);
		expect(bad.body).toMatchObject({
			ok: false,
			error: { code: "SERVICE_UNAVAILABLE" },
		});
		expect(bad.text).not.toContain("private-value");
		const good = await api.get("/api/v1/health").expect(200);
		expect(good.body).toMatchObject({ ok: true, data: { status: "ok" } });
	} finally {
		query.mockRestore();
		vi.unstubAllEnvs();
	}
});

test("startup rejects requests, shutdown ends SSE and waits for detached work once", async () => {
	const service = managedServer((_req, res) => {
		res.setHeader("Content-Type", "text/event-stream");
		res.write(": heartbeat\n\n");
	});
	const api = request(service.server);
	const disconnect = vi.fn(async () => {});
	let release = () => {};
	let background = true;
	const pending = trackOperation(
		() =>
			new Promise<void>((resolve) => {
				release = resolve;
			}),
	);
	try {
		service.server.listen(0, "127.0.0.1");
		await once(service.server, "listening");
		await api.get("/").expect(503);
		service.ready();
		const address = service.server.address();
		if (!address || typeof address === "string") throw Error("No TCP port");
		const stream = await fetch(`http://127.0.0.1:${address.port}/`, {
			signal: AbortSignal.timeout(3000),
		});
		expect(stream.status).toBe(200);
		const stop = service.stop(() => background, disconnect, 3000);
		expect(service.stop(() => false, disconnect)).toBe(stop);
		expect(await stream.text()).toBe(": heartbeat\n\n");
		background = false;
		await sleep(40);
		expect(disconnect).not.toHaveBeenCalled();
		release();
		await pending;
		expect(await stop).toBe(true);
		expect(disconnect).toHaveBeenCalledTimes(1);
	} finally {
		release();
		service.server.close();
		service.server.closeAllConnections();
	}
});

test("shutdown deadlines cover active tasks and a hung database disconnect", async () => {
	await expect(
		trackOperation(() => {
			throw Error("failed");
		}),
	).rejects.toThrow("failed");
	for (const busy of [true, false]) {
		const service = managedServer((_req, res) => res.end());
		service.server.listen(0, "127.0.0.1");
		await once(service.server, "listening");
		const disconnect = vi.fn(() => new Promise<void>(() => {}));
		expect(await service.stop(() => busy, disconnect, 75)).toBe(false);
		expect(disconnect).toHaveBeenCalledTimes(busy ? 0 : 1);
	}
});
