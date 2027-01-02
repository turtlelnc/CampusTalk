import { randomBytes } from "node:crypto";
import { channel } from "node:diagnostics_channel";
import { existsSync } from "node:fs";
import request from "supertest";
import { afterAll, expect, test, vi } from "vitest";
import { app } from "../src/app.js";
import { db, digest, password, uid } from "../src/core.js";
import { binaryRule3, targetIds } from "../src/relay/cases.js";
import { wasmURL } from "../src/relay/rust.js";
import { verification } from "../src/relay/verification.js";

afterAll(async () => {
	vi.unstubAllEnvs();
	await db.$disconnect();
});

test("/relay/verify checks the session and rule before dispatch, returns the same response in all modes", async () => {
	const target = new URL(process.env.DATABASE_URL ?? "");
	if (target.pathname !== "/campustalk_test" || !["127.0.0.1", "localhost"].includes(target.hostname))
		throw new Error("Use isolated local campustalk_test");
	const origin = "http://127.0.0.1:5173";
	const secret = () => randomBytes(32).toString("hex");
	vi.stubEnv("FRONTEND_ORIGIN", origin);
	vi.stubEnv("APP_SECRET", secret());
	vi.stubEnv("ENCRYPTION_KEY", secret());
	const token = secret();
	await db.user.create({
		data: {
			schoolId: uid(),
			username: uid(),
			password: await password(secret()),
			role: "STUDENT",
			sessions: { create: { hash: digest(token), expires: new Date(Date.now() + 60_000) } },
		},
	});
	const api = app();
	const post = (input: object, cookie = `ct=${token}`) => request(api)
		.post("/api/v1/relay/verify")
		.set({ Origin: origin, "X-CampusTalk": "1", Cookie: cookie })
		.send(input);
	const input = { rule: binaryRule3(targetIds()) };
	const events: unknown[] = [];
	const telemetry = channel("campustalk.relay.compute");
	const collect = (event: unknown) => events.push(event);
	telemetry.subscribe(collect);
	try {
		await post(input, "").expect(401);
		await post({ ...input, targetItems: ["A", "A"] }).expect(422);
		expect(events).toHaveLength(0);
		const required = process.env.RELAY_REQUIRE_WASM === "1" || existsSync(wasmURL);
		for (const mode of ["ts", "shadow", "rust"] as const) {
			vi.stubEnv("RELAY_COMPUTE", mode);
			const response = await post(input).expect(200);
			expect(response.body.data).toEqual(verification(input));
			const outcome = mode === "ts" ? mode : !required ? "unavailable" : mode === "shadow" ? "shadow-match" : "rust";
			expect(events.at(-1)).toEqual({ mode, outcome, durationMs: expect.any(Number) });
		}
	} finally {
		telemetry.unsubscribe(collect);
	}
});
