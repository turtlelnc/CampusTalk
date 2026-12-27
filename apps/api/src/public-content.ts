export const INVALID_TOOL_MESSAGE =
	"模型返回的工具指令未执行，请核对任务结果。";

const DSML_MARKUP = /(?:<\s*)?[|｜]\s*[|｜]\s*DSML\s*[|｜]\s*[|｜]/i;
const TOOL_TOKEN_MARKUP =
	/<\s*[|｜]tool[▁_](?:call|calls)[▁_](?:begin|end)[|｜]>/i;

export function containsToolMarkup(text: string) {
	return DSML_MARKUP.test(text) || TOOL_TOKEN_MARKUP.test(text);
}

export function safeAssistantText(text: string) {
	return containsToolMarkup(text) ? INVALID_TOOL_MESSAGE : text;
}

export function publicEventPayload(type: string, payload: unknown) {
	if (
		type === "message.completed" &&
		payload &&
		typeof payload === "object" &&
		!Array.isArray(payload) &&
		typeof (payload as { content?: unknown }).content === "string"
	) {
		const message = payload as { content: string };
		return {
			...message,
			content: safeAssistantText(message.content),
		};
	}
	return payload;
}
