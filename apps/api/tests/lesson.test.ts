import { describe, test, expect } from "vitest";
import { buildLessonPlan, practiceSummary } from "../src/lesson.js";
import { registry } from "../src/tools.js";

const mistakes = [
	{ number: 1, prompt: "题1", topic: "二次函数", students: 3 },
	{ number: 2, prompt: "题2", topic: "二次函数", students: 12 },
	{ number: 3, prompt: "题3", topic: "因式分解", students: 8 },
	{ number: 4, prompt: "题4", topic: "因式分解", students: 5 },
	{ number: 5, prompt: "题5", topic: "方程", students: 1 },
];

describe("V4-03 讲评方案", () => {
	test("时长总和精确等于给定分钟数", () => {
		for (const d of [8, 15, 22, 40]) {
			const plan = buildLessonPlan(d, mistakes);
			expect(plan.total).toBe(d);
			expect(plan.sections.reduce((n, s) => n + s.minutes, 0)).toBe(d);
		}
	});
	test("不强制前三题，按错误人数降序优先", () => {
		const plan = buildLessonPlan(22, mistakes);
		const order = plan.sections.filter((s) => s.question).map((s) => s.question!.number);
		expect(order[0]).toBe(2); // 错误人数最多 12
		expect(order[1]).toBe(3);
		expect(order).toContain(4); // 22 分钟能容纳全部 5 题
		expect(plan.excluded).toHaveLength(0);
	});
	test("短时长装不下全部错题时明确取舍并给出替代方案", () => {
		const plan = buildLessonPlan(8, mistakes);
		const picked = plan.sections.filter((s) => s.question);
		expect(picked.length).toBe(5); // 8 分钟 = 2 导入 + 5 题 + 1 收尾
		const tight = buildLessonPlan(5, mistakes);
		expect(tight.sections.filter((s) => s.question).length).toBe(2); // 5 = 2 + 2 + 1
		expect(tight.excluded.length).toBe(3);
		expect(tight.tradeoff.join("")).toContain("时长 5 分钟装不下");
	});
	test("无错题或非法时长抛出明确错误", () => {
		expect(() => buildLessonPlan(15, [])).toThrow(/NO_REVIEWED_MISTAKES/);
		expect(() => buildLessonPlan(4, mistakes)).toThrow(/DURATION_OUT_OF_RANGE/);
		expect(() => buildLessonPlan(15.5, mistakes)).toThrow(/DURATION_OUT_OF_RANGE/);
	});
	test("原题重练与 AI 生成新题分开标识", () => {
		expect(practiceSummary({ assignmentTitle: "第二周作业", title: "二次函数重练", numbers: [2, 3], generated: false })).toContain("原题重练");
		expect(practiceSummary({ assignmentTitle: "第二周作业", title: "二次函数重练", numbers: [2, 3], generated: true })).toContain("AI 生成新题");
	});
});

test("create_lesson_plan 的声明与执行共用参数 schema，duration 必填", () => {
	const tool = registry.find((x) => x.name === "create_lesson_plan");
	expect(tool).toBeTruthy();
	expect(tool!.description).not.toContain("15 分钟");
	expect(tool!.description).not.toContain("15分钟");
	expect(tool!.description).toContain("duration");
	const schema = tool!.inputSchema as { required?: string[] };
	expect(schema.required).toEqual(expect.arrayContaining(["classId", "assignmentId", "duration"]));
	expect(tool!.input.safeParse({ classId: "A", assignmentId: "hw", duration: 22 }).success).toBe(true);
	expect(tool!.input.safeParse({ classId: "A", assignmentId: "hw" }).success).toBe(false);
	expect(tool!.input.safeParse({ classId: "A", assignmentId: "hw", duration: 4 }).success).toBe(false);
	expect(tool!.input.safeParse({ classId: "A", assignmentId: "hw", duration: 22, focus: ["二次函数"] }).success).toBe(true);
});
