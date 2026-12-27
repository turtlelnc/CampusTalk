import { z } from "zod";
import type { User, Document } from "@prisma/client";
import {
	uid,
	check,
	create,
	permit,
	permissions,
	save,
	type Tx,
} from "./core.js";
import { send, state, transition } from "./events.js";
import { propose } from "./approval.js";
import { connect } from "./campus.js";
import {
	blank,
	register,
	defineView,
	applyAction,
	locate,
} from "./intelligence.js";
import * as c from "./shared.js";
const group = c.o({ classId: c.id }),
	assignment = group.extend({ assignmentId: c.id });
const selection = assignment.extend({
	numbers: c.numbers,
	title: c.label.max(80),
});
const pi = c.o({
	title: c.label,
	schema: c.schema,
	viewType: c.view.shape.type,
	rows: z.array(z.record(c.id, c.value)).max(16),
});
function tool(
	name: string,
	description: string,
	input: z.ZodType,
	requiredPermissions = ["tasks:create"],
	riskLevel: "read" | "draft" | "write" = "read",
) {
	const { $schema: _, ...inputSchema } = z.toJSONSchema(input);
	return {
		name,
		id: name,
		description,
		input,
		inputSchema,
		input_schema: inputSchema,
		requiredPermissions,
		riskLevel,
		requiresApproval: riskLevel === "write",
		requires_approval: riskLevel === "write",
	};
}
const hw = ["homework:read"],
	mc = ["moralscore:read"];
export const registry = [
	tool(
		"grade_homework",
		"把本条消息的所有作业附件提交给 MSH 并批改，必须由教师确认。学生和作业 ID 必须来自授权映射。",
		assignment.extend({ studentId: c.id }),
		["homework:read", "homework:publish"],
		"write",
	),
	tool(
		"list_assignments",
		"查询已映射的作业，按最新优先，依据 subject 选择学科",
		group,
		hw,
	),
	tool("get_assignment_stats", "已复核学情、知识点及错因", assignment, hw),
	tool("get_common_mistakes", "按去重错误人数排序并展示前三题", assignment, hw),
	tool(
		"get_student_learning",
		"个人学习数据",
		assignment.extend({ studentId: c.id }),
		hw,
	),
	tool(
		"create_lesson_plan",
		"根据前三道错题生成15分钟讲评方案",
		assignment,
		[...hw, "reports:read"],
		"draft",
	),
	tool(
		"create_practice_draft",
		"按明确题号创建重练草稿，暂停等待用户确认发布",
		selection,
		[...hw, "homework:draft", "homework:publish"],
		"draft",
	),
	tool(
		"publish_assignment",
		"仅生成发布请求，真实发布必须由用户审批",
		selection,
		[...hw, "homework:publish"],
		"write",
	),
	tool("get_class_behavior", "班级德育概况", group, mc),
	tool("get_behavior_statistics", "行为类别及统计期汇总", group, mc),
	tool(
		"get_student_behavior",
		"授权个人记录",
		group.extend({ studentId: c.id }),
		mc,
	),
	tool(
		"create_class_report",
		"同一班级的学情与德育分栏报告草稿",
		assignment,
		[...hw, ...mc, "reports:read"],
		"draft",
	),
	tool(
		"create_space",
		"创建个人信息空间，rows 使用字段 ID，仅录入用户原文中明确提供的值，待用户核实",
		pi,
		["tasks:create"],
		"draft",
	),
	tool(
		"update_view",
		"修改已知个人视图，须提供当前 revision",
		c.view.extend({ space_id: c.id, view_id: c.id, expected_revision: c.rev }),
		["tasks:create"],
		"draft",
	),
	tool(
		"create_view",
		"为个人空间添加视图",
		c.view.extend({ space_id: c.id }),
		["tasks:create"],
		"draft",
	),
	tool("clarify", "需要用户提供更多信息时提问", c.o({ question: c.label })),
];
export function allowed(user: User) {
	return registry.filter((t) =>
		t.requiredPermissions.every((p) => permissions(user.role).includes(p)),
	);
}
export async function execute(
	user: User,
	name: string,
	raw: unknown,
	signal: AbortSignal,
	messageId: string,
	content: string,
) {
	const def = registry.find((t) => t.name === name);
	check(def, 403);
	permit(user, ...def.requiredPermissions);
	const input = def.input.parse(raw);
	signal.throwIfAborted();
	type Commit = (tx: Tx, row: Document) => Promise<void>;
	let commit: Commit = async () => {};
	const artifacts: c.Artifact[] = [];
	function add(type: string, title: string, data: object, sources: object[]) {
		artifacts.push(
			c.artifact.parse({ type, title, data, sources, id: uid(), version: 1 }),
		);
	}
	if (name === "clarify") {
		const { question } = c.o({ question: c.label }).parse(input);
		commit = async (tx, row) => {
			const item = await create(
				tx,
				user.id,
				"clarification",
				{ question },
				row.id,
			);
			state(row).clarification_id = item.id;
			state(row).clarification = { clarification_id: item.id, question };
			await send(tx, row, "clarification.required", {
				clarification_id: item.id,
				question,
			});
			await transition(tx, row, "waiting_input");
		};
		return { commit, artifacts, result: { question } };
	}
	if (name === "create_space") {
		const data = pi.parse(input),
			id = uid(),
			s = blank(data.title);
		const schema = register(s, id, data.schema);
		const view = defineView(s, id, {
			title: data.title,
			type: data.viewType,
			schema_id: schema.id,
			columns: schema.fields.map((f) => ({ field_id: f.id, label: f.label })),
		});
		for (const values of data.rows) {
			check(
				Object.values(values).every((x) => content.includes(String(x))),
				422,
			);
			applyAction(
				s,
				view.id,
				{
					action_id: "create_record",
					client_action_id: uid(),
					expected_revision: 1,
					arguments: values,
					kind: "inference",
				},
				messageId,
			);
		}
		commit = async (tx, row) => {
			s.task_id = row.id;
			const space = await create(tx, user.id, "space", s, "", id);
			await send(tx, space, "schema.updated", {
				space_id: id,
				schema_id: schema.id,
				version: 1,
			});
			await send(tx, space, "view.updated", { view_id: view.id, revision: 1 });
			await send(tx, space, "facts.updated", { space_id: id, revision: 1 });
			await create(tx, user.id, "schema", {}, id, schema.id);
			await create(tx, user.id, "view", {}, id, view.id);
			for (const f of s.records.flatMap((r) => r.facts))
				await create(tx, user.id, "fact", {}, id, f.id);
			await send(tx, row, "schema.updated", {
				space_id: id,
				schema_id: schema.id,
				version: 1,
			});
			await send(tx, row, "view.updated", { view_id: view.id, revision: 1 });
			await send(tx, row, "facts.updated", { space_id: id, revision: 1 });
		};
		return { commit, artifacts, result: { space_id: id, view_id: view.id } };
	}
	if (name === "create_view" || name === "update_view") {
		const { space_id, view_id, expected_revision, ...v } = c.view
				.extend({
					space_id: c.id,
					view_id: c.id.optional(),
					expected_revision: c.rev.optional(),
				})
				.parse(input),
			id = view_id ?? uid();
		commit = async (tx, row) => {
			const { s, row: space } = await locate(tx, user.id, "space", space_id);
			if (view_id)
				check(
					s.views.some(
						(x) => x.id === view_id && x.revision === expected_revision,
					),
				);
			const view = defineView(s, space_id, v, id);
			await save(tx, space, s);
			if (!view_id) await create(tx, user.id, "view", {}, space_id, id);
			await send(tx, space, "view.updated", {
				view_id: id,
				revision: view.revision,
			});
			await send(tx, row, "view.updated", {
				view_id: id,
				revision: view.revision,
			});
		};
		return { commit, artifacts, result: { view_id: id } };
	}
	const { classId, assignmentId, studentId } = input as {
		classId: string;
		assignmentId: string;
		studentId?: string;
	};
	let result: object = {};
	if (name.includes("behavior")) {
		const info = await (await connect(user, "MC", classId, signal)).behavior(
			studentId,
		);
		add(
			"report",
			"德育统计",
			{
				sections: Object.entries(info.data).map(([heading, val]) => ({
					heading,
					body: JSON.stringify(val),
				})),
			},
			[info.source],
		);
		result = { available: true };
	} else {
		const api = await connect(user, "MSH", classId, signal);
		if (name === "list_assignments") {
			const { items, source } = await api.list();
			result = {
				items: items.map(({ id, subject, created_at }) => ({
					id,
					subject,
					created_at,
				})),
			};
			add(
				"table",
				"作业",
				{
					columns: ["作业", "学科", "创建时间"],
					rows: items.map((i) => [i.title, i.subject, i.created_at]),
				},
				[source],
			);
		} else if (studentId) {
			const item = await api.learning(assignmentId, studentId);
			add("text", "个人学习记录", { text: JSON.stringify(item.data) }, [
				item.source,
			]);
			result = { available: true };
		} else {
			const d = await api.homework(assignmentId),
				top = d.questions.slice(0, 3);
			result = {
				...d.overview,
				top: top.map(({ number, students }) => ({ number, students })),
			};
			if (name === "get_common_mistakes")
				add(
					"table",
					"高频错题",
					{
						columns: ["题号", "题干", "错误人数", "知识点"],
						rows: top.map((q) => [q.number, q.prompt, q.students, q.topic]),
					},
					[d.source],
				);
			if (name === "get_assignment_stats")
				add(
					"report",
					"复核统计",
					{
						sections: [
							{ heading: "概况", body: JSON.stringify(d.overview) },
							{ heading: "知识点", body: JSON.stringify(d.knowledge) },
							{ heading: "错因", body: JSON.stringify(d.reasons ?? []) },
						],
					},
					[d.source],
				);
			if (name === "create_lesson_plan") {
				check(top.length, 409, "NO_REVIEWED_MISTAKES");
				add(
					"report",
					"15 分钟讲评方案",
					{
						sections: [
							{
								heading: "导入 · 2 分钟",
								body: "独立回看原题，标记出错步骤。",
							},
							...top.map((q) => ({
								heading: `第 ${q.number} 题 · ${12 / top.length} 分钟`,
								body: `${q.prompt}\n围绕${q.topic}，先请学生展示原解，再对照正确步骤，最后独立订正。`,
							})),
							{ heading: "收尾 · 1 分钟", body: "写下一条自查规则并提交。" },
						],
					},
					[d.source],
				);
			}
			if (name === "create_class_report") {
				const b = await (await connect(user, "MC", classId, signal)).behavior();
				add(
					"report",
					"班级综合报告草稿",
					{
						sections: [
							{ heading: "已复核作业", body: JSON.stringify(d.overview) },
							{ heading: "德育统计", body: JSON.stringify(b.data) },
						],
					},
					[d.source, b.source],
				);
			}
			if (name === "create_practice_draft" || name === "publish_assignment") {
				const args = selection.parse(input);
				check(
					args.numbers.every((n) => d.questions.some((q) => q.number === n)),
					422,
				);
				add(
					"table",
					"发布预览",
					{
						columns: ["题号", "题干"],
						rows: d.questions
							.filter((q) => args.numbers.includes(q.number))
							.map((q) => [q.number, q.prompt]),
					},
					[d.source],
				);
				commit = (tx, row) =>
					propose(
						tx,
						row,
						{
							...args,
							id: uid(),
							version: 1,
							sourceRevision: d.source.revision,
						},
						[d.source],
					);
				result = { requiresApproval: true };
			}
		}
	}
	return { commit, artifacts, result };
}
