import { test, expect, vi, afterEach } from "vitest";
import { query, catalog, destination } from "../src/connectors.js";
import { seal } from "../src/core.js";
import { officialIndex } from "../src/shared.js";
afterEach(() => {
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
});
test("catalog reads manifests only, rejects scripts and off-list endpoints", async () => {
	const http = vi
		.fn()
		.mockResolvedValueOnce(new Response("lesson"))
		.mockResolvedValueOnce(
			Response.json({ name: "lesson", prompt: "Prepare a lesson" }),
		);
	vi.stubGlobal("fetch", http);
	expect((await catalog(officialIndex)).items[0].enabled).toBe(false);
	expect(http.mock.calls[1][0]).toBe(
		"https://raw.githubusercontent.com/turtlelnc/CampusTalk-Plugin/HEAD/lesson/plugin.json",
	);
	http
		.mockResolvedValueOnce(new Response("lesson"))
		.mockResolvedValueOnce(
			Response.json({ name: "lesson", prompt: "text", script: "run" }),
		);
	await expect(catalog(officialIndex)).rejects.toThrow();
	await expect(catalog("https://example.invalid/index.json")).rejects.toThrow();
	expect(() => destination("GraphQL", "https://example.invalid")).toThrow();
});
test.each(["Feishu", "Notion", "DingTalk"] as const)(
	"connector %s binds credentials to the school and hides tokens",
	async (kind) => {
		vi.stubEnv("APP_SECRET", "a".repeat(40));
		vi.stubEnv("FRONTEND_ORIGIN", "https://example.invalid");
		vi.stubEnv("ENCRYPTION_KEY", "f".repeat(64));
		const url = destination(kind, "");
		const secret = seal("test-token", JSON.stringify(["school", kind, url]));
		const http = vi
			.fn()
			.mockResolvedValueOnce(Response.json({ code: 0, name: "test-token" }));
		vi.stubGlobal("fetch", http);
		await expect(query("other", { kind, url, secret })).rejects.toThrow();
		expect(http).not.toHaveBeenCalled();
		expect(
			(await query("school", { kind, url, secret })).content,
		).not.toContain("test-token");
		expect(http.mock.calls[0][1].redirect).toBe("error");
	},
);
