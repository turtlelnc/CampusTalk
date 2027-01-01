import { expect, test } from "vitest";
import { execute } from "../src/tools.js";
import { excerpt, matches } from "../src/memory.js";
import type { User } from "@prisma/client";
const user = { id: "owner", role: "TEACHER", active: true } as User;
test("scores and counts cannot cross the student or metric boundary", async () => {
	const text = "张三90分错2题，李四85分错3题";
	const quote = excerpt(text, ["张三", "李四"], "张三");
	expect(matches(quote, 90, "得分")).toBe(true);
	expect(matches(quote, 2, "得分")).toBe(false);
	expect(matches(quote, 3, "错题数")).toBe(false);
	const omitted = excerpt("张三90分，李四85分", ["张三"], "张三");
	expect(matches(omitted, 85, "得分")).toBe(false);
	expect(matches(omitted, 90, "得分")).toBe(true);
	expect(matches("张三90分 李四85分", 85, "得分")).toBe(false);
	const counts = excerpt("张三共做10道题，错2题", ["张三"], "张三");
	expect(matches(counts, 10, "错题数")).toBe(false);
	expect(matches(counts, 2, "错题数")).toBe(true);
	const fields = ["姓名", "得分"].map((label, i) => ({
		id: "f" + i,
		key: "f" + i,
		label,
		required: true,
		kind: "fact",
		type: i ? "integer" : "string",
	}));
	await expect(
		execute(
			user,
			"create_space",
			{
				title: "作业",
				viewType: "table",
				schema: { name: "记录", fields },
				rows: [
					{ f0: "张三", f1: 85 },
					{ f0: "李四", f1: 90 },
				],
			},
			new AbortController().signal,
			"message",
			text,
		),
	).rejects.toThrow();
});
test("an agent cannot supply a status, type, or evidence on a proposed correction", async () => {
	for (const extra of [
		{ kind: "fact" },
		{ status: "confirmed" },
		{ source_id: "fake" },
	])
		await expect(
			execute(
				user,
				"propose_fact_update",
				{
					space_id: "s",
					expected_revision: 1,
					fact_id: "f",
					value: 1,
					...extra,
				},
				new AbortController().signal,
				"m",
				"1",
			),
		).rejects.toThrow();
});
