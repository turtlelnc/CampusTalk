import { createParser } from "eventsource-parser";
import { z } from "zod";
import { db, check, open, seal, Failure } from "./core.js";
import type { ModelConfig } from "@prisma/client";
const capabilities = z.strictObject({
	streaming: z.boolean(),
	toolCalling: z.boolean(),
	structuredOutput: z.boolean(),
	vision: z.boolean(),
});
export type Call = {
	id: string;
	type: "function";
	function: { name: string; arguments: string };
};
export type Turn = {
	text: string;
	calls: Call[];
	usage?: { prompt_tokens: number; completion_tokens: number };
};
export interface ModelProvider {
	run(
		messages: object[],
		tools: object[],
		signal: AbortSignal,
		delta: (text: string) => Promise<void>,
	): Promise<Turn>;
}
export const defaults = {
	openai: "https://api.openai.com/v1",
	deepseek: "https://api.deepseek.com",
	qwen: "https://dashscope.aliyuncs.com/compatible-mode/v1",
	compatible: "",
};
export const providers = Object.keys(defaults);
export function endpoint(url: string) {
	const parsed = new URL(url);
	check(
		!parsed.username &&
			!parsed.password &&
			!parsed.search &&
			!parsed.hash &&
			(parsed.protocol === "https:" ||
				(process.env.NODE_ENV !== "production" &&
					parsed.protocol === "http:" &&
					["127.0.0.1", "localhost"].includes(parsed.hostname))),
		503,
	);
	return url.replace(/\/$/, "");
}
export async function configure() {
	for (const [provider, url] of Object.entries(defaults)) {
		const p = provider.toUpperCase(),
			key = process.env[`${p}_API_KEY`];
		if (!key || !process.env[`${p}_MODEL`]?.trim()) continue;
		const model = z.string().min(1).parse(process.env[`${p}_MODEL`]);
		const data = {
			provider,
			model,
			baseURL: endpoint(process.env[`${p}_BASE_URL`] || url),
			encryptedApiKey: seal(key, provider),
			timeout: 45000,
			maxOutputTokens: 2048,
			capabilities: capabilities.parse(
				JSON.parse(
					process.env[`${p}_CAPABILITIES`] ||
						JSON.stringify({
							streaming: true,
							toolCalling: provider !== "compatible",
							structuredOutput: false,
							vision: false,
						}),
				),
			),
		};
		await db.modelConfig.upsert({
			where: { provider },
			create: data,
			update: data,
		});
	}
}
const chunk = z.object({
	usage: z
		.object({ prompt_tokens: z.int(), completion_tokens: z.int() })
		.nullish(),
	choices: z.array(
		z.object({
			finish_reason: z.string().nullish(),
			delta: z
				.object({
					content: z.string().nullish(),
					tool_calls: z
						.array(
							z.object({
								index: z.int().min(0).max(7),
								id: z.string().nullish(),
								function: z
									.object({
										name: z.string().nullish(),
										arguments: z.string().nullish(),
									})
									.optional(),
							}),
						)
						.nullish(),
				})
				.optional(),
		}),
	),
});
export async function decode(
	stream: ReadableStream<Uint8Array>,
	delta: (text: string) => Promise<void>,
) {
	const result: Turn = { text: "", calls: [] },
		calls = new Map<number, Call>();
	let finished = false,
		size = 0,
		pending = "";
	const parser = createParser({
		onEvent: ({ data }) => {
			if (data === "[DONE]") return;
			const frame = chunk.parse(JSON.parse(data));
			if (frame.usage) result.usage = frame.usage;
			const choice = frame.choices[0];
			if (choice?.finish_reason) {
				check(["stop", "tool_calls"].includes(choice.finish_reason), 502);
				finished = true;
			}
			pending += choice?.delta?.content ?? "";
			for (const part of choice?.delta?.tool_calls ?? []) {
				const call: Call = calls.get(part.index) ?? {
					id: "",
					type: "function",
					function: { name: "", arguments: "" },
				};
				call.id += part.id ?? "";
				call.function.name += part.function?.name ?? "";
				call.function.arguments += part.function?.arguments ?? "";
				calls.set(part.index, call);
			}
		},
	});
	const decoder = new TextDecoder();
	for await (const bytes of stream as unknown as AsyncIterable<Uint8Array>) {
		size += bytes.length;
		check(size < 2000000, 502);
		parser.feed(decoder.decode(bytes, { stream: true }));
		if (pending) {
			result.text += pending;
			await delta(pending);
			pending = "";
		}
	}
	check(finished && (calls.size || result.text), 502);
	for (const call of calls.values()) {
		check(call.id && call.function.name, 502);
		result.calls.push(call);
	}
	return result;
}
export class Chat implements ModelProvider {
	constructor(
		private config: ModelConfig,
		private keyContext = config.provider,
		private authorize?: () => Promise<void>,
	) {}
	async run(
		messages: object[],
		tools: object[],
		signal: AbortSignal,
		delta: (text: string) => Promise<void>,
	) {
		await this.authorize?.();
		const c = this.config,
			cap = capabilities.parse(c.capabilities);
		check(cap.streaming, 503);
		const combined = AbortSignal.any([signal, AbortSignal.timeout(c.timeout)]);
		try {
			const res = await fetch(`${endpoint(c.baseURL)}/chat/completions`, {
				method: "POST",
				signal: combined,
				redirect: "error",
				headers: {
					Authorization: `Bearer ${open(c.encryptedApiKey, this.keyContext)}`,
					"Content-Type": "application/json",
				},
				body: JSON.stringify({
					model: c.model,
					messages,
					stream: true,
					tools: cap.toolCalling && tools.length ? tools : undefined,
					...(c.provider === "compatible"
						? {}
						: { stream_options: { include_usage: true } }),
					[c.provider === "openai" ? "max_completion_tokens" : "max_tokens"]:
						c.maxOutputTokens,
					...(c.provider === "deepseek"
						? { thinking: { type: "disabled" } }
						: c.provider === "qwen"
							? { enable_thinking: false }
							: {}),
				}),
			});
			if (!res.ok) await res.body?.cancel().catch(() => undefined);
			check(res.status !== 429, 429);
			check(res.ok && res.body, 502);
			const turn = await decode(res.body, delta);
			check(cap.toolCalling || !turn.calls.length, 502);
			return turn;
		} catch (e) {
			if (combined.aborted) throw new Failure(504, "TIMEOUT");
			if (e instanceof Failure) throw e;
			throw new Failure(502, "PROVIDER_ERROR");
		}
	}
}
