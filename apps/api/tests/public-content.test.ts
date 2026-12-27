import { test, expect } from "vitest";
import { expose } from "../src/core.js";
import {
	INVALID_TOOL_MESSAGE,
	containsToolMarkup,
	publicEventPayload,
	safeAssistantText,
} from "../src/public-content.js";

test("legacy assistant tool markup is sanitized for messages and SSE", () => {
	const raw =
		'<｜｜DSML｜｜ invoke name="create_space"><｜｜DSML｜｜ parameter name="title">课程表';
	expect(containsToolMarkup(raw)).toBe(true);
	expect(containsToolMarkup("< | | DSML | | calls>")).toBe(true);
	expect(containsToolMarkup("<｜tool▁calls▁begin｜>")).toBe(true);
	expect(containsToolMarkup("普通回复")).toBe(false);
	expect(safeAssistantText(raw)).toBe(INVALID_TOOL_MESSAGE);
	expect(safeAssistantText("普通回复")).toBe("普通回复");

	const row = {
		id: "message-1",
		revision: 3,
		kind: "message",
		body: { role: "assistant", content: raw },
	} as unknown as Parameters<typeof expose>[0];
	expect(expose(row)).toMatchObject({
		id: "message-1",
		revision: 3,
		role: "assistant",
		content: INVALID_TOOL_MESSAGE,
	});
	const user = {
		...row,
		id: "message-2",
		body: { role: "user", content: raw },
	} as unknown as Parameters<typeof expose>[0];
	expect(expose(user).content).toBe(raw);

	const event = publicEventPayload("message.completed", {
		message_id: "message-1",
		content: raw,
	}) as { content: string };
	expect(event.content).toBe(INVALID_TOOL_MESSAGE);
	const other = publicEventPayload("tool.completed", { content: raw }) as {
		content: string;
	};
	expect(other.content).toBe(raw);
});
