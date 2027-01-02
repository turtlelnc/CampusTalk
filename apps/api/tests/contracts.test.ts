import { test, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { randomBytes } from "node:crypto";
import { Chat, decode } from "../src/provider.js";
import { seal } from "../src/core.js";
import { blank, defineView, register, applyAction } from "../src/space.js";
import { artifact, event } from "../src/shared.js";
test("OpenAPI matches the release and has unique operation IDs", () => {
	const doc = parse(
		readFileSync("../../packages/contracts/openapi.yaml", "utf8"),
	);
	const { version } = JSON.parse(readFileSync("../../package.json", "utf8"));
	expect(version).toMatch(/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/);
	expect(doc.info.version).toBe(version);
	const ops = Object.values(
		doc.paths as Record<string, Record<string, { operationId: string }>>,
	).flatMap((p) => Object.values(p).map((x) => x.operationId));
	expect(new Set(ops).size).toBe(ops.length);
	expect(doc.openapi).toBe("3.1.0");
	const relay = readFileSync("src/http/relay.ts", "utf8");
	const endpoints = [...relay.matchAll(/route\(\s*"(\w+)",\s*"([^"]+)"/g)];
	expect(endpoints.length).toBeGreaterThanOrEqual(28);
	for (const [, method, route] of endpoints) {
		const uri = route.replace(/:(\w+)/g, "{$1}");
		const op = doc.paths[uri]?.[method];
		expect(op, method + " " + uri).toBeDefined();
		if (method === "patch" || method === "post")
			expect(op.requestBody.required).toBe(true);
	}
	expect(doc.paths["/classes/{id}"].post).toBeUndefined();
	expect(
		doc.paths["/classes"].get.responses[200].content["application/json"].schema
			.properties.data.type,
	).toBe("array");
	expect(artifact.safeParse({ type: "script" }).success).toBe(false);
	expect(event.safeParse({ type: "reasoning" }).success).toBe(false);
});
test("schema compatibility, field ids, revision and typed views", () => {
	const space = blank("学习");
	const field = {
		id: "a",
		key: "when",
		label: "时间",
		type: "date",
		required: true,
	};
	const input = { name: "计划", fields: [field] };
	const s = register(space, "s", input);
	expect(() =>
		register(space, "s", { ...input, fields: [field, field] }),
	).toThrow();
	expect(() =>
		register(
			space,
			"s",
			{ ...input, fields: [{ ...field, type: "integer" }] },
			s.id,
		),
	).toThrow();
	expect(() =>
		register(
			space,
			"s",
			{ ...input, fields: [{ ...field, id: "other" }] },
			s.id,
		),
	).toThrow();
	expect(
		register(
			space,
			"s",
			{ ...input, fields: [{ ...field, label: "日期" }] },
			s.id,
		).version,
	).toBe(2);
	const view = {
		schema_id: s.id,
		title: "计划",
		type: "timeline",
		columns: [{ field_id: field.id, label: "日期" }],
	};
	expect(() => defineView(space, "s", { ...view, type: "chart" })).toThrow();
	expect(() => defineView(space, "s", { ...view, html: "unsafe" })).toThrow();
	const v = defineView(space, "s", view);
	expect(() =>
		applyAction(space, v.id, {
			action_id: "create_record",
			client_action_id: "c",
			arguments: { a: "2027-02-30" },
			expected_revision: 1,
		}),
	).toThrow();
});
test("fragmented tool arguments and usage parsing", async () => {
	const chunks = [
		{ index: 0, id: "a", function: { name: "read", arguments: '{"x":' } },
		{ index: 0, function: { arguments: "1}" } },
	].map(
		(part, i) =>
			`data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [part] }, finish_reason: i ? "tool_calls" : null }] })}\r\n\r\n`,
	);
	const bytes = new TextEncoder().encode(
		`${chunks.join("")}data: {"choices":[],"usage":{"prompt_tokens":4,"completion_tokens":2}}\n\n`,
	);
	const result = await decode(
		new ReadableStream({
			start(ctrl) {
				for (const b of bytes) ctrl.enqueue(Uint8Array.of(b));
				ctrl.close();
			},
		}),
		async () => {},
	);
	expect(result.calls[0].function.arguments).toBe('{"x":1}');
	expect(result.usage?.prompt_tokens).toBe(4);
});
test.each(["openai", "deepseek", "qwen", "compatible"])(
	"%s request profile and throttling",
	async (provider) => {
		vi.stubEnv("APP_SECRET", "s".repeat(32));
		vi.stubEnv("ENCRYPTION_KEY", randomBytes(32).toString("hex"));
		vi.stubEnv("FRONTEND_ORIGIN", "http://localhost:5173");
		vi.stubEnv("DATABASE_URL", "mysql://localhost/campustalk_test");
		const mock = vi.fn(
			async (_url: string, _init: RequestInit) =>
				new Response("", { status: 429 }),
		);
		vi.stubGlobal("fetch", mock);
		try {
			const chat = new Chat({
				provider,
				baseURL: "https://example.invalid/v1",
				encryptedApiKey: seal("test", provider),
				model: "fixture",
				timeout: 200,
				maxOutputTokens: 200,
				capabilities: {
					vision: false,
					toolCalling: true,
					structuredOutput: false,
					streaming: true,
				},
			});
			await expect(
				chat.run([], [], AbortSignal.timeout(1000), async () => {}),
			).rejects.toMatchObject({ status: 429 });
			const args = JSON.parse(String(mock.mock.calls[0][1].body));
			expect(
				args[provider === "openai" ? "max_completion_tokens" : "max_tokens"],
			).toBe(200);
			if (provider === "deepseek") expect(args.thinking.type).toBe("disabled");
			if (provider === "qwen") expect(args.enable_thinking).toBe(false);
		} finally {
			vi.unstubAllGlobals();
			vi.unstubAllEnvs();
		}
	},
);

test("every embedded OpenAPI schema points to a registered component", () => {
	const doc = parse(
		readFileSync("../../packages/contracts/openapi.yaml", "utf8"),
	);
	const references = [...JSON.stringify(doc).matchAll(/"\$ref":"([^"]+)"/g)];
	expect(references.length).toBeGreaterThan(20);
	for (const [, reference] of references) {
		expect(reference).toMatch(/^#\/components\/schemas\/[\w-]+$/);
		expect(doc.components.schemas[reference.split("/").at(-1)!]).toBeDefined();
	}
	expect(
		doc.paths["/classes/{id}/learning/{eventId}/actions"].post.requestBody
			.required,
	).toBe(true);
	expect(doc.paths["/classes/{id}/rules/history"].get).toBeDefined();
});
