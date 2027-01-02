import { resolveModel } from "../src/personal-models.js";
import { zipSync, strToU8 } from "fflate";
let recovered = false,
	uploads = 0,
	recognitions = 0;
import { existsSync } from "node:fs";
import { createServer } from "node:http";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import request from "supertest";
import { beforeAll, afterAll, test, expect } from "vitest";
import { app } from "../src/app.js";
import { uid, db, password, seal, create } from "../src/core.js";
import { configure, decode } from "../src/provider.js";
import { expirePending } from "../src/approval.js";
import { recover } from "../src/runtime.js";
import { connect } from "../src/campus.js";
import { registry } from "../src/tools.js";
import { numbers } from "../src/shared.js";
import type { User } from "@prisma/client";
const origin = "http://127.0.0.1:5173",
	headers = { Origin: origin, "X-CampusTalk": "1" };
const pw = randomBytes(24).toString("hex");
let url = "",
	writes = 0,
	revision = 1,
	unknown = false,
	down = false;
const fixture = createServer(async (req, res) => {
	const path = req.url ?? "";
	let raw = "";
	for await (const chunk of req) raw += chunk;
	const send = (value: unknown) => {
		res.setHeader("Content-Type", "application/json");
		res.end(JSON.stringify(value));
	};
	if (path === "/chat/completions") {
		const { messages } = JSON.parse(raw);
		const command = messages
			.filter((m: { role: string }) => m.role === "user")
			.at(-1).content;
		const step = messages.filter(
			(m: { role: string }) => m.role === "tool",
		).length;
		if (command === "slow") await wait(1000);
		const args = { classId: "A", assignmentId: "hw" };
		if (command === "forbidden" && step === 1)
			recovered = messages.at(-1).content.includes("PERMISSION_DENIED");
		const plan: Record<string, [string, object][]> = {
			批改小松: [["grade_homework", { ...args, studentId: "stu" }]],
			report: [
				["get_class_behavior", { classId: "A" }],
				["create_class_report", args],
			],
			practice: [
				["list_assignments", { classId: "A" }],
				["get_common_mistakes", args],
				["create_lesson_plan", args],
				[
					"create_practice_draft",
					{ ...args, numbers: [1, 2, 3], title: "练习" },
				],
			],
			复习数学: [
				[
					"create_space",
					{
						title: "复习",
						schema: {
							name: "计划",
							fields: [
								{
									id: "topic",
									key: "topic",
									label: "主题",
									type: "string",
									required: true,
								},
							],
						},
						viewType: "table",
						rows: [{ topic: "数学" }],
					},
				],
			],
			forbidden: [["get_common_mistakes", { ...args, classId: "B" }]],
		};
		const mixed = "小松错3题，可能粗心，明天复习";
		if (command === mixed || command === "只有13题") {
			const bad = command !== mixed;
			const values = bad
				? { count: 3 }
				: { count: 3, estimate: "可能粗心", next: "明天复习" };
			const fields = Object.keys(values).map((id) => ({
				id,
				key: id,
				label: id,
				type: id === "count" ? "integer" : "string",
				required: true,
				kind:
					id === "count" ? "fact" : id === "estimate" ? "inference" : "plan",
			}));
			plan[command] = Array.from({ length: bad ? 6 : 1 }, () => [
				"create_space",
				{
					title: "教师核对",
					viewType: "table",
					schema: { name: "跟踪", fields },
					rows: [values],
				},
			]);
		}
		if (command === "甲生3乙生5") {
			const field = (id: string, label: string) => ({
				id,
				key: id,
				label,
				kind: "fact",
				required: true,
				type: "integer",
			});
			const args = (label: string) => ({
				title: "共享列",
				viewType: "table",
				schema: { name: "成绩", fields: [field("score", label)] },
				rows: [{ score: 3 }, { score: 5 }],
			});
			plan[command] = [
				["create_space", args("错词数（课代表报，待复核）")],
				["create_space", args("错词数")],
			];
		}
		if (command === "更新数学" || command === "下一周") {
			const result = step ? JSON.parse(messages.at(-1).content) : {};
			plan[command] = [
				[
					"get_assignment_stats",
					{ ...args, assignmentId: command === "更新数学" ? "hw" : "week4" },
				],
				["refresh_space", { evidence_ids: [result.evidence_id] }],
			];
		}
		if (command === "对比函数") {
			const data = step ? JSON.parse(messages.at(-1).content) : {};
			plan[command] = [
				["list_spaces", {}],
				["query_records", { space_id: data.items?.[0].space_id }],
				[
					"compare_mastery",
					{
						space_id: data.space_id,
						expected_revision: data.revision,
						from_record: data.records?.[0].id,
						to_record: data.records?.[1].id,
						inference: "可能有所改善",
						plan: "再练两题",
					},
				],
			];
		}
		if (command === "伪造统计")
			plan[command] = [["refresh_space", { evidence_ids: ["fake"] }]];
		if (command === "张三90分错2题，李四85分错3题") {
			const fields = ["姓名", "得分", "错题数"].map((label, i) => ({
				label,
				id: "f" + i,
				key: "f" + i,
				type: i ? "integer" : "string",
				required: true,
				kind: "fact",
			}));
			plan[command] = [
				[
					"create_space",
					{
						title: "成绩",
						viewType: "table",
						schema: { name: "成绩", fields },
						rows: [
							{ f0: "张三", f1: 90, f2: 2 },
							{ f0: "李四", f1: 85, f2: 3 },
						],
					},
				],
			];
		}
		if (command === "把张三错题数改成3") {
			const data = step ? JSON.parse(messages.at(-1).content) : {};
			plan[command] = [
				["list_spaces", {}],
				["query_records", { space_id: data.items?.[0].space_id }],
				[
					"propose_fact_update",
					{
						space_id: data.space_id,
						fact_id: data.records?.[0].facts[2].id,
						expected_revision: data.revision,
						value: 3,
					},
				],
			];
		}
		if (command === "删除李四" || command === "加一列备注") {
			const data = step ? JSON.parse(messages.at(-1).content) : {};
			const target = {
				space_id: data.space_id,
				expected_revision: data.revision,
			};
			plan[command] = [
				["list_spaces", {}],
				[
					command === "删除李四" ? "query_records" : "get_space",
					{ space_id: data.items?.[0].space_id },
				],
				command === "删除李四"
					? ["propose_archive", { ...target, record_id: data.records?.[1]?.id }]
					: [
							"propose_schema_update",
							{
								...target,
								schema_id: data.schemas?.[0]?.id,
								schema_version: 1,
								field: {
									id: "remark",
									key: "remark",
									type: "string",
									label: "备注",
									required: false,
								},
							},
						],
			];
		}
		if (command === "模型故障") {
			res.writeHead(502);
			res.end();
			return;
		}
		const call = plan[command]?.[step];
		res.setHeader("Content-Type", "text/event-stream");
		const delta = call
			? {
					tool_calls: [
						{
							index: 0,
							id: "call",
							function: { name: call[0], arguments: JSON.stringify(call[1]) },
						},
					],
				}
			: {
					content:
						command === "伪工具"
							? "<｜｜DSML｜｜ calls>"
							: command === JSON.stringify(["账号", "姓名"])
								? JSON.stringify({ account: 0, name: 1 })
								: "完成",
					reasoning_content: "PRIVATE",
				};
		res.end(
			`data: ${JSON.stringify({ choices: [{ delta, finish_reason: call ? "tool_calls" : "stop" }], usage: { prompt_tokens: 4, completion_tokens: 2 } })}\n\ndata: [DONE]\n\n`,
		);
		return;
	}
	if (down) {
		res.writeHead(503);
		res.end();
		return;
	}
	if (path === "/api/campus/provision") {
		const actor = JSON.parse(raw) as { id: string; role: string };
		const isMsh = req.headers["x-campus-key"] === process.env.MSH_BRIDGE_KEY;
		return send({
			id: actor.id,
			role: isMsh
				? "teacher"
				: actor.role === "TEACHER"
					? "DUTY_TEACHER"
					: "SYSTEM_ADMIN",
			token: "a".repeat(64),
		});
	}
	const msh = req.headers.cookie === "sc_session=teacher";
	if (
		msh &&
		path === "/api/assignments/hw/submissions" &&
		raw.includes("student") &&
		raw.includes("page-1.png")
	) {
		uploads++;
		return send([{ id: "submission", fileCount: 1 }]);
	}
	if (msh && path === "/api/submissions/submission/recognize") {
		recognitions++;
		return send({ items: [{ score: 2 }], score: 2, scoreTotal: 3 });
	}
	if (path === "/api/me")
		return send(
			msh
				? { id: "u", role: "teacher", school_id: "s" }
				: { user: { id: "u", role: "DUTY_TEACHER", school_id: "s" } },
		);
	if (path === "/api/analytics/overview?classId=external")
		return send({
			kpis: { recordCount: 1, totalAdds: 3, totalDeducts: 0 },
			range: { from: "a", to: "b" },
			categories: [],
		});
	if (path === "/api/teaching/assignments")
		return send([
			{ id: "hw", subject: "数学", title: "作业", created_at: "today" },
		]);
	if (
		path === "/api/teaching/assignments/hw" ||
		path === "/api/teaching/assignments/week4"
	)
		return send({
			stats: {
				assignment: {
					id: path.endsWith("hw") ? "hw" : "week4",
					subject: "数学",
					title: "练习",
				},
				overview: { reviewedCount: revision, pendingCount: 0, mistakeCount: 3 },
				knowledgePoints: [
					{ title: "函数", correctRate: path.endsWith("hw") ? 0.7 : 0.8 },
				],
				highFrequencyQuestions: [1, 2, 3].map((number) => ({
					number,
					prompt: `题${number}`,
					wrongCount: 2,
					studentDetails: [
						{ studentKey: "x" },
						{ studentKey: number === 1 ? "x" : "y" },
					],
				})),
			},
		});
	if (
		path.endsWith("/mistakes-to-assignment") &&
		msh &&
		req.method === "POST"
	) {
		writes++;
		if (unknown) {
			req.socket.destroy();
			return;
		}
		return send({
			id: "receipt",
			title: "练习",
			questionCount: JSON.parse(raw).numbers.length,
		});
	}
	res.writeHead(404);
	res.end();
});
let api: ReturnType<typeof app>,
	teacher: User,
	student: User,
	cookie: string,
	other: string;
const post = (path: string, body: object = {}, token = cookie) =>
	request(api)
		.post(`/api/v1/${path}`)
		.set(headers)
		.set("Cookie", token)
		.send(body);
const get = (path: string, token = cookie) =>
	request(api).get(`/api/v1/${path}`).set("Cookie", token);
const patch = (path: string, b: object) =>
	request(api)
		.patch(`/api/v1/${path}`)
		.set(headers)
		.set("Cookie", cookie)
		.send(b);
async function login(username: string) {
	return (
		await post("auth/login", { username, password: pw }, "").expect(200)
	).headers["set-cookie"][0].split(";")[0];
}
beforeAll(async () => {
	if (existsSync(".env.test.local")) process.loadEnvFile(".env.test.local");
	const target = new URL(process.env.DATABASE_URL ?? "");
	if (
		target.pathname !== "/campustalk_test" ||
		!["127.0.0.1", "localhost"].includes(target.hostname)
	)
		throw Error("Use isolated local campustalk_test");
	fixture.listen(0, "127.0.0.1");
	await once(fixture, "listening");
	url = `http://127.0.0.1:${(fixture.address() as { port: number }).port}`;
	Object.assign(process.env, {
		APP_SECRET: pw,
		ENCRYPTION_KEY: randomBytes(32).toString("hex"),
		FRONTEND_ORIGIN: origin,
		COMPATIBLE_API_KEY: pw,
		COMPATIBLE_BASE_URL: url,
		COMPATIBLE_MODEL: "fixture",
		COMPATIBLE_CAPABILITIES: JSON.stringify({
			toolCalling: true,
			streaming: true,
			structuredOutput: false,
			vision: false,
		}),
		MSH_BASE_URL: url,
		MC_BASE_URL: url,
		MSH_PUBLISH: "true",
		MSH_BRIDGE_KEY: randomBytes(32).toString("hex"),
		MC_BRIDGE_KEY: randomBytes(32).toString("hex"),
	});
	for (const key of ["OPENAI", "DEEPSEEK", "QWEN"])
		delete process.env[`${key}_API_KEY`];
	await configure();
	api = app();
	const schoolId = uid();
	const make = async (role: string) =>
		db.user.create({
			data: { schoolId, role, password: await password(pw), username: uid() },
		});
	teacher = await make("TEACHER");
	student = await make("STUDENT");
	for (const system of ["MSH", "MC"])
		await db.identity.create({
			data: {
				owner: teacher.id,
				schoolId,
				system,
				externalRole: system === "MSH" ? "teacher" : "DUTY_TEACHER",
				externalUserId: "u",
				credential: seal("teacher", teacher.id + system),
				externalScope: {
					school: "s",
					classes: [
						{
							id: "A",
							externalId: "external",
							students: [{ id: "stu", externalId: "student", label: "小松" }],
							assignments: ["hw", "week4"],
							label: "二班",
						},
					],
				},
			},
		});
	cookie = await login(teacher.username);
	other = await login(student.username);
});
afterAll(async () => {
	fixture.closeAllConnections();
	fixture.close();
	await db.$disconnect();
});
const msg = (content: string) => ({
	content,
	model_id: "compatible",
	client_message_id: uid(),
});
async function start(content: string, token = cookie) {
	const r = await post("tasks", msg(content), token).expect(202);
	return r.body.data.task_id;
}
async function settled(id: string, token = cookie) {
	for (let n = 0; n < 150; n++) {
		const t = (await get(`tasks/${id}`, token).expect(200)).body.data;
		if (!["queued", "running"].includes(t.status)) return t;
		await wait(30);
	}
	throw Error("task did not stop");
}
test("CSRF, invalid login, cookie session, logout and role isolation", async () => {
	await request(api).post("/api/v1/auth/login").send({}).expect(403);
	await post("auth/login", {
		username: teacher.username,
		password: "invalid",
	}).expect(401);
	await get("auth/me", "").expect(401);
	await get("tools/publish_assignment", other).expect(404);
	const token = await login(student.username);
	await post("auth/logout", {}, token).expect(200);
	await get("auth/me", token).expect(401);
});
test("message replay, conflict, real SSE cursor and ownership", async () => {
	const b = msg("hello"),
		r = await post("tasks", b).expect(202),
		id = r.body.data.task_id;
	expect((await post("tasks", b)).body.data.task_id).toBe(id);
	await post("tasks", { ...b, content: "changed" }).expect(409);
	await get(`tasks/${id}`, other).expect(404);
	await get(`tasks/${id}/events`, other).expect(404);
	const path = `tasks/${id}/events`,
		stream = await get(path).expect(200);
	expect(stream.text).not.toContain("message.delta");
	expect(stream.text).toContain("message.completed");
	expect(stream.text).not.toContain("PRIVATE");
	expect(stream.text).toContain("task.completed");
	const resumed = await get(path).set("Last-Event-ID", "2").expect(200);
	expect(resumed.text.startsWith("id: 3\n")).toBe(true);
});
test("abort and startup recovery", async () => {
	const id = await start("slow");
	await post(`tasks/${id}/cancel`).expect(200);
	expect((await settled(id)).status).toBe("cancelled");
	const row = await create(db, teacher.id, "task", {
		status: "running",
		seq: 0,
	});
	await recover();
	expect((await settled(row.id)).status).toBe("interrupted");
});
test("concurrent restart scans page tasks and quarantine uncertain publication once", async () => {
	const owner = teacher.id,
		before = writes,
		approval_id = uid(),
		task = uid();
	const ids = Array.from({ length: 52 }, () => uid());
	await db.document.createMany({
		data: ids.map((id, i) => ({
			owner,
			id,
			kind: "task",
			body: { status: i % 2 ? "queued" : "cancelling", seq: 0 },
		})),
	});
	await create(
		db,
		owner,
		"task",
		{ status: "running", seq: 0, approval_id },
		"",
		task,
	);
	await create(
		db,
		owner,
		"approval",
		{ status: "executing", taskId: task },
		task,
		approval_id,
	);
	await Promise.all([recover(), recover()]);
	expect(
		await db.taskEvent.count({
			where: { taskId: { in: [task, ...ids] }, type: "task.interrupted" },
		}),
	).toBe(ids.length + 1);
	const p = await db.document.findUniqueOrThrow({ where: { id: approval_id } });
	expect(p.body).toMatchObject({ status: "failed", error: "VERIFY_IN_MSH" });
	expect((await settled(task)).status).toBe("interrupted");
	const path = "tasks/" + task + "/events";
	const replay = await get(path).set("Last-Event-ID", "2").expect(200);
	expect(replay.text).toBe("");
	await get(path).set("Last-Event-ID", "3").expect(400);
	expect(writes).toBe(before);
});
test("class scope, unmapped system and unavailability", async () => {
	expect((await settled(await start("forbidden"))).status).toBe("completed");
	expect(recovered).toBe(true);
	await expect(
		connect(student, "MC", "A", AbortSignal.timeout(1000)),
	).rejects.toMatchObject({ status: 403 });
	down = true;
	try {
		await expect(
			connect(teacher, "MSH", "A", AbortSignal.timeout(1000)),
		).rejects.toMatchObject({ status: 502 });
	} finally {
		down = false;
	}
});
test("read-only MC report with separate sources", async () => {
	const t = await settled(await start("report"));
	expect(t.status).toBe("completed");
	expect(
		t.artifacts[1].sources.map((x: { system: string }) => x.system),
	).toEqual(["MSH", "MC"]);
});
async function draft() {
	const t = await settled(await start("practice"));
	expect(t.status).toBe("awaiting_approval");
	const a = (await get(`tasks/${t.id}/approvals`)).body.data.items.at(-1);
	return {
		t,
		path: `approvals/${a.id}/decision`,
		b: { operation_hash: a.operation_hash, decision: "approve" },
	};
}
test("selected questions, draft conflict, invalidation and cancellation", async () => {
	for (const x of [[], [-1], [0], [1, 1], ["1"]])
		expect(numbers.safeParse(x).success).toBe(false);
	const before = writes,
		{ t, path, b } = await draft();
	expect(t.artifacts[1].data.rows[0][0]).toBe(2);
	const p = `tasks/${t.id}/drafts/${t.draft.id}`;
	const edit = { numbers: [1], title: "新标题", expected_revision: 1 };
	await patch(p, { ...edit, numbers: [99] }).expect(422);
	await patch(p, edit).expect(200);
	await patch(p, edit).expect(409);
	await post(path, b).expect(409);
	await post(`tasks/${t.id}/cancel`).expect(200);
	expect(writes).toBe(before);
});
test("stale source, rejection, ownership and single execution", async () => {
	const old = await draft(),
		before = writes;
	revision++;
	await post(old.path, old.b).expect(409);
	await post(old.path, { ...old.b, decision: "reject" }).expect(200);
	const { path, b } = await draft();
	await post(path, b, other).expect(404);
	await post(path, { ...b, approved: true }).expect(422);
	expect(writes).toBe(before);
	const res = await Promise.all([post(path, b), post(path, b)]);
	expect(res.map((x) => x.status)).toContain(200);
	expect((await post(path, b).expect(200)).body.data.receipt.id).toBe(
		"receipt",
	);
	expect(writes).toBe(before + 1);
});
test("lost receipt never retries", async () => {
	revision++;
	const { path, b } = await draft(),
		before = writes;
	unknown = true;
	try {
		await post(path, b).expect(502);
		await post(path, b).expect(409);
		expect(writes).toBe(before + 1);
	} finally {
		unknown = false;
	}
});
test("review status in a column title must be corrected before committing", async () => {
	const t = await settled(await start("甲生3乙生5"));
	expect(t.status).toBe("completed");
	expect(t.usage).toHaveLength(3);
	expect(t.artifacts).toHaveLength(1);
	const v = (await get(`spaces/${t.artifacts[0].id}/views`)).body.data.items[0];
	expect(v.columns).toEqual([{ field_id: "score", label: "错词数" }]);
});
test("tool markup and exhausted retries are not success", async () => {
	const invalid = await settled(await start("伪工具"));
	expect(invalid.status).toBe("failed");
	expect(invalid.error).toBe("INVALID_TOOL_RESPONSE");
	const t = await settled(await start("只有13题"));
	expect(t.status).toBe("failed");
	expect(t.error).toBe("SPACE_NOT_CREATED");
	expect(t.usage).toHaveLength(3);
	expect(t.artifacts).toHaveLength(0);
});
test("generated columns remain distinct and pending through decisions", async () => {
	const t = await settled(await start("小松错3题，可能粗心，明天复习"));
	expect(t.status).toBe("completed");
	const sid = t.artifacts[0].id;
	const pending = (await get(`spaces/${sid}/pending`)).body.data.items;
	expect(pending.map((f: { kind: string }) => f.kind)).toEqual([
		"fact",
		"inference",
		"plan",
	]);
	const events = await get(`tasks/${t.id}/events`);
	expect(events.text).toContain("tool.completed");
	for (const [index, decision] of ["correct", "reject", "confirm"].entries()) {
		await post(`facts/${pending[index].id}/resolve`, {
			decision,
			expected_revision: 1,
			...(index === 0 ? { value: 4, reason: "复核" } : {}),
		}).expect(200);
	}
	const record = (await get(`spaces/${sid}/records`)).body.data.items[0];
	expect(record.values).toEqual({ count: 4, next: "明天复习" });
	expect(record.facts[0].evidence[1].reason).toBe("复核");
	expect((await get(`spaces/${sid}/pending`)).body.data.items).toHaveLength(0);
});
test("agent space persists, evidence and inference survive correction", async () => {
	const t = await settled(await start("复习数学"));
	expect(t.status).toBe("completed");
	api = app();
	const s = (await get("spaces")).body.data.items[0];
	await get(`spaces/${s.id}`, other).expect(404);
	const f = (await get(`spaces/${s.id}/pending`)).body.data.items[0];
	const path = `facts/${f.id}/resolve`;
	expect(
		(
			await post(path, { decision: "confirm", expected_revision: 1 }).expect(
				200,
			)
		).body.data.kind,
	).toBe("inference");
	await post(path, { decision: "reject", expected_revision: 1 }).expect(409);
	await post(path, {
		decision: "correct",
		expected_revision: 2,
		value: "函数",
		reason: "用户核实",
	}).expect(200);
	expect((await get(`facts/${f.id}/history`)).body.data.items).toHaveLength(2);
	const view = (await get(`spaces/${s.id}/views`)).body.data.items[0];
	const args = {
		action_id: "create_record",
		client_action_id: uid(),
		expected_revision: view.revision,
		arguments: { topic: "复习" },
		dependencies: [f.id],
	};
	const out = await post(`views/${view.id}/actions`, args).expect(200);
	expect((await post(`views/${view.id}/actions`, args)).body.data.id).toBe(
		out.body.data.id,
	);
	await post(path, {
		decision: "correct",
		expected_revision: 3,
		value: "语文",
		reason: "更新",
	}).expect(200);
	expect((await get(`spaces/${s.id}/pending`)).body.data.items[0].status).toBe(
		"conflicted",
	);
});
test("web request headers, session approval and display names", async () => {
	const res = await request(api)
		.post("/api/v1/auth/login")
		.set({ Origin: origin, "X-Requested-With": "CampusTalk" })
		.send({ username: teacher.username, password: pw })
		.expect(200);
	expect(res.body.data.name).toBe(teacher.username);
	expect((await get("models")).body.data.items[0].name).toBe("fixture");
	const s = (await post("sessions", { title: "联调" })).body.data;
	const t = await settled(
		(await post(`sessions/${s.id}/messages`, msg("practice"))).body.data
			.task_id,
	);
	expect(t.status).toBe("waiting_approval");
	expect(t.runtime_status).toBe("awaiting_approval");
	const item = (await get(`tasks/${t.id}/approvals`)).body.data.items[0];
	expect(item.approval_id).toBe(t.approval_id);
	expect(item.operation.summary).toContain("重练");
	await post(`tasks/${t.id}/cancel`).expect(200);
});
test("expiry prevents execution even with the original hash", async () => {
	const { t, path, b } = await draft(),
		before = writes;
	const a = await db.document.findUniqueOrThrow({
		where: { id: t.approval_id },
	});
	await db.document.update({
		where: { id: a.id },
		data: {
			body: { ...(a.body as object), expires_at: new Date(0).toISOString() },
		},
	});
	await expirePending();
	expect((await settled(t.id)).status).toBe("cancelled");
	await post(path, b).expect(409);
	expect(writes).toBe(before);
});
test("session continuation, attachment isolation and deletion", async () => {
	const s = (await post("sessions", { title: "联调" }).expect(200)).body.data;
	const first = await post(`sessions/${s.id}/messages`, msg("hello")).expect(
		202,
	);
	const t = await settled(first.body.data.task_id);
	expect(t.session_id).toBe(s.id);
	const second = await post(`tasks/${t.id}/messages`, msg("continue")).expect(
		202,
	);
	expect((await settled(second.body.data.task_id)).session_id).toBe(s.id);
	expect((await get(`sessions/${s.id}/messages`)).body.data.items).toHaveLength(
		4,
	);
	const r = await request(api)
		.post("/api/v1/files")
		.set(headers)
		.set("Cookie", cookie)
		.attach("file", Buffer.from("file"), "note.txt")
		.expect(200);
	const file = `files/${r.body.data.id}`;
	await get(`${file}/content`, other).expect(404);
	expect((await get(`${file}/content`)).body.toString()).toBe("file");
	await request(api)
		.delete(`/api/v1/${file}`)
		.set(headers)
		.set("Cookie", cookie)
		.expect(200);
	await get(file).expect(404);
});
test("space event ownership and cursor replay", async () => {
	const s = (await post("spaces", { title: "日历" })).body.data;
	const path = `spaces/${s.id}`;
	const schema = (
		await post(`${path}/schemas`, {
			name: "计划",
			fields: [
				{
					id: "field",
					key: "topic",
					type: "string",
					label: "主题",
					required: true,
				},
			],
		}).expect(200)
	).body.data;
	await post(`${path}/views`, {
		title: "计划",
		type: "table",
		schema_id: schema.id,
		columns: [{ field_id: "field", label: "主题" }],
	}).expect(200);
	await get(`${path}/events`, other).expect(404);
	const http = api.listen(0, "127.0.0.1");
	await once(http, "listening");
	try {
		const reply = await fetch(
			`http://127.0.0.1:${(http.address() as { port: number }).port}/api/v1/${path}/events`,
			{
				headers: { cookie, "Last-Event-ID": "1" },
				signal: AbortSignal.timeout(2500),
			},
		);
		const reader = reply.body?.getReader();
		const frame = new TextDecoder().decode((await reader?.read())?.value);
		expect(frame).toContain("event: view.updated");
		expect(frame).not.toContain("schema.updated");
		await reader?.cancel();
	} finally {
		http.closeAllConnections();
		http.close();
	}
});
test("registry rejects arbitrary tools and partial SSE", async () => {
	expect(registry.some((t) => t.name === "shell")).toBe(false);
	const stream = new Response('data: {"choices":[]}\n\n').body;
	if (stream)
		await expect(decode(stream, async () => {})).rejects.toMatchObject({
			status: 502,
		});
});

test("school creates a bound teacher and invitations are single-use", async () => {
	const registered = await post(
		"auth/register",
		{ username: uid(), password: pw, kind: "school", schoolName: "测试学校" },
		"",
	).expect(200);
	const admin = registered.headers["set-cookie"][0].split(";")[0];
	const adminId = registered.body.data.id as string;
	const username = uid();
	await post("school/teachers", { username, password: pw }, admin).expect(200);
	const bound = await login(username);
	const apiKey = randomBytes(22).toString("hex");
	const saved = await post(
		"models",
		{
			provider: "compatible",
			model: "school-assistant",
			apiKey,
			baseURL: url,
			toolCalling: true,
		},
		admin,
	).expect(200);
	const sharePath = "models/" + saved.body.data.id + "/share";
	const grant = { expected_revision: 1, grant_revision: 0, enable: true };
	await post(sharePath, grant, bound).expect(403);
	await post(sharePath, grant, admin).expect(200);
	await post(sharePath, grant, admin).expect(409);
	const options = await get("models", bound);
	expect(options.text).not.toContain(apiKey);
	expect(options.body.data.items[0].id).toBe("school-default");
	await post("models/school-default/test", {}, bound).expect(200);
	const member = await db.user.findUniqueOrThrow({ where: { username } });
	const cached = await resolveModel(member.id, "school-default");
	await post("models/school-default/test", {}, other).expect(403);
	await post(
		sharePath,
		{ ...grant, grant_revision: 1, enable: false },
		admin,
	).expect(200);
	await post("models/school-default/test", {}, bound).expect(403);
	await expect(
		cached.run([], [], new AbortController().signal, async () => {}),
	).rejects.toMatchObject({ status: 403 });
	expect((await get("school", bound)).body.data).toMatchObject({
		canBind: false,
		name: "测试学校",
	});
	expect(
		(await post("workbenches/MC", {}, bound).expect(200)).body.data.url,
	).toBe(url);
	const teacherId = (await get("auth/me", bound)).body.data.id as string;
	await post("workbenches/MSH", {}, admin).expect(200);
	await post("workbenches/MC", {}, admin).expect(200);
	const identities = await db.identity.findMany({
		where: { owner: { in: [adminId, teacherId] } },
		orderBy: [{ owner: "asc" }, { system: "asc" }],
	});
	expect(identities).toHaveLength(4);
	expect(
		identities
			.filter((link) => link.owner === adminId)
			.map((link) => [link.system, link.externalRole]),
	).toEqual([
		["MC", "SYSTEM_ADMIN"],
		["MSH", "teacher"],
	]);
	expect(
		identities
			.filter((link) => link.owner === teacherId)
			.map((link) => [link.system, link.externalRole]),
	).toEqual([
		["MC", "DUTY_TEACHER"],
		["MSH", "teacher"],
	]);
	const first = (
		await post(
			"auth/register",
			{ username: uid(), password: pw, kind: "teacher" },
			"",
		).expect(200)
	).headers["set-cookie"][0].split(";")[0];
	const second = (
		await post(
			"auth/register",
			{ username: uid(), password: pw, kind: "teacher" },
			"",
		).expect(200)
	).headers["set-cookie"][0].split(";")[0];
	expect((await get("school", first)).body.data.canBind).toBe(true);
	await post("school/invite", {}, first).expect(403);
	const issue = async () =>
		(await post("school/invite", {}, admin).expect(200)).body.data.code;
	const old = await issue();
	const code = await issue();
	expect((await get("school", admin)).headers["x-invite-expires"]).toMatch(
		/Z$/,
	);
	expect(
		(await get("school", first)).headers["x-invite-expires"],
	).toBeUndefined();
	await post("school/bind", { code: old }, first).expect(422);
	const results = await Promise.all(
		[first, second].map((token) => post("school/bind", { code }, token)),
	);
	expect(results.map((r) => r.status).sort()).toEqual([200, 422]);
	expect((await get("school", admin)).headers["x-invite-expires"]).toBe(
		"inactive",
	);
	const winner = results[0].status === 200 ? first : second;
	expect((await get("school", winner)).body.data.name).toBe("测试学校");
	await post("school/bind", { code: await issue() }, winner).expect(403);
});

test("personal provider isolation, key redaction, chat, revision and removal", async () => {
	const apiKey = randomBytes(24).toString("hex");
	const input = {
		provider: "compatible",
		baseURL: url,
		model: "private-chat",
		toolCalling: false,
	};
	await post("models", {
		...input,
		apiKey,
		baseURL: "https://invalid.example",
	}).expect(422);
	const { id } = (await post("models", { ...input, apiKey }).expect(200)).body
		.data;
	const models = await get("models").expect(200);
	expect(models.text).not.toContain(apiKey);
	expect(models.text).not.toContain("encryptedApiKey");
	expect((await get("models", other)).text).not.toContain(id);
	expect(
		JSON.stringify(
			(await db.document.findUniqueOrThrow({ where: { id } })).body,
		),
	).not.toContain(apiKey);
	await post(`models/${id}/test`, {}, other).expect(404);
	await post("tasks", { ...msg("hello"), model_id: id }, other).expect(404);
	const expected_revision = models.body.data.items.find(
		(item: { id: string }) => item.id === id,
	).revision;
	await post("models", {
		...input,
		id,
		expected_revision,
		model: "changed",
	}).expect(200);
	await post(`models/${id}/test`, {}).expect(200);
	const task = await post("tasks", { ...msg("hello"), model_id: id }).expect(
		202,
	);
	expect((await settled(task.body.data.task_id)).status).toBe("completed");
	await post(`models/${id}/remove`, { expected_revision }).expect(409);
	await post(`models/${id}/remove`, {
		expected_revision: expected_revision + 1,
	}).expect(200);
	await post(`models/${id}/test`, {}).expect(404);
});

test("approved scoped MSH multipart grading survives client disconnect", async () => {
	const file = (
		await request(api)
			.post("/api/v1/files")
			.set(headers)
			.set("Cookie", cookie)
			.attach("file", Buffer.from("89504e470d0a1a0a", "hex"), "a.png")
			.expect(200)
	).body.data.id;
	const body = { ...msg("批改小松"), attachments: [file] };
	await post("tasks", body, other).expect(404);
	const t = await settled(
		(await post("tasks", body).expect(202)).body.data.task_id,
	);
	expect(t.status).toBe("awaiting_approval");
	const a = (await get(`tasks/${t.id}/approvals`)).body.data.items[0];
	expect(uploads).toBe(0);
	const path = `approvals/${a.id}`,
		b = { decision: "approve", operation_hash: a.operation_hash };
	await post(path, b).expect(200);
	await post(path, b).expect(200);
	expect([uploads, recognitions]).toEqual([1, 1]);
	expect((await settled(t.id)).receipt.recognized).toBe(true);
	const replay = await get(`tasks/${t.id}/events`);
	expect(replay.text).not.toContain("tool.started");
});

test("closing an SSE client does not cancel execution", async () => {
	const server = api.listen(0, "127.0.0.1");
	await once(server, "listening");
	try {
		const id = await start("slow");
		const path = `tasks/${id}/events`;
		const reply = await fetch(
			`http://127.0.0.1:${(server.address() as { port: number }).port}/api/v1/${path}`,
			{ headers: { cookie }, signal: AbortSignal.timeout(3000) },
		);
		const reader = reply.body?.getReader();
		const data = new TextDecoder().decode((await reader?.read())?.value);
		expect(data).toContain("id: 1");
		await reader?.cancel();
		expect((await settled(id)).status).toBe("completed");
		const replay = await get(path).set("Last-Event-ID", "1").expect(200);
		expect(replay.text).toContain("message.completed");
		expect(replay.text).not.toContain("id: 1\n");
	} finally {
		server.closeAllConnections();
		server.close();
	}
});

test("Excel import requires school admin confirmation, binds and rejects replay", async () => {
	const admin = (
		await post(
			"auth/register",
			{
				username: uid(),
				password: pw,
				kind: "school",
				schoolName: "Excel School",
			},
			"",
		).expect(200)
	).headers["set-cookie"][0].split(";")[0];
	const username = uid();
	const file = Buffer.from(
		zipSync({
			"[Content_Types].xml": strToU8("<Types/>"),
			"xl/workbook.xml": strToU8(
				'<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Teachers" sheetId="1" r:id="rId1"/></sheets></workbook>',
			),
			"xl/_rels/workbook.xml.rels": strToU8(
				'<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
			),
			"xl/worksheets/sheet1.xml": strToU8(
				'<worksheet><dimension ref="A1:B2"/><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>账号</t></is></c><c r="B1" t="inlineStr"><is><t>姓名</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>' +
					username +
					'</t></is></c><c r="B2" t="inlineStr"><is><t>测试教师</t></is></c></row></sheetData></worksheet>',
			),
		}),
	);
	const upload = (session: string) =>
		request(api)
			.post("/api/v1/school/imports")
			.set(headers)
			.set("Cookie", session)
			.field("model", "compatible")
			.attach("file", file, "teachers.xlsx");
	await upload(cookie).expect(403);
	const res = await upload(admin);
	expect(res.body.data?.items).toEqual([{ username, name: "测试教师" }]);
	expect(res.body.data.ai).toBe(true);
	const path = "school/imports/" + res.body.data.id + "/confirm";
	expect(await db.user.count({ where: { username } })).toBe(0);
	await post(path, { confirm: false }, admin).expect(422);
	const done = await post(path, { confirm: true }, admin).expect(200);
	expect(done.body.data.items[0].password.length).toBeGreaterThanOrEqual(12);
	await post(path, { confirm: true }, admin).expect(409);
	await upload(admin).expect(422);
});

test("verified MSH evidence is run scoped and new weeks append once", async () => {
	const forged = await settled(await start("伪造统计"));
	expect(forged.status).toBe("failed");
	expect(forged.artifacts).toHaveLength(0);
	expect(forged.steps.at(-1).event).toBe("tool.failed");
	const unrelated = (await post("spaces", { title: "独立空间" })).body.data;
	const refresh = async (space_id: string) =>
		settled(
			(await post("tasks", { ...msg("更新数学"), space_id }).expect(202)).body
				.data.task_id,
		);
	expect((await refresh(unrelated.id)).status).toBe("failed");
	const first = await settled(await start("更新数学"));
	const id = first.artifacts.at(-1).id;
	expect((await refresh(unrelated.id)).status).toBe("failed");
	expect((await refresh(id)).status).toBe("completed");
	for (const command of ["更新数学", "下一周"]) {
		const next = await settled(await start(command));
		expect(next.artifacts.at(-1).id).toBe(id);
	}
	const rows = (await get(`spaces/${id}/records`)).body.data.items;
	expect(rows).toHaveLength(2);
	for (const [i, r] of rows.entries()) {
		expect(r.values).toEqual({});
		expect(r.facts[2]).toMatchObject({
			value: i ? 0.8 : 0.7,
			kind: "fact",
			status: "pending",
			evidence: [
				{
					source_type: "tool_result",
					path: "knowledgePoints[0].correctRate",
					subject: i ? "week4" : "hw",
				},
			],
		});
	}
	expect((await settled(await start("对比函数"))).status).toBe("failed");
	for (const r of rows) {
		const [first, ...others] = r.facts;
		await post("facts/" + first.id + "/resolve", {
			decision: "confirm",
			expected_revision: 1,
			related: others.map((f: { id: string }) => ({
				id: f.id,
				expected_revision: 1,
			})),
		}).expect(200);
	}
	expect((await settled(await start("对比函数"))).status).toBe("completed");
	const review = (await get("spaces/" + id + "/records")).body.data.items[2]
		.facts;
	expect(review.map((x: { kind: string }) => x.kind)).toEqual([
		"fact",
		"inference",
		"plan",
	]);
	expect(review[0].value).toBe(0.1);
	expect(review[0].evidence.at(-1).source_type).toBe("calculation");
	await post("facts/" + rows[0].facts[2].id + "/resolve", {
		decision: "correct",
		expected_revision: 2,
		value: 0.69,
		reason: "复查",
	}).expect(200);
	expect(
		(await get("spaces/" + id + "/records")).body.data.items[2].facts[0].status,
	).toBe("conflicted");
	await get(`spaces/${id}/records`, other).expect(404);
	await post("tasks", { ...msg("hello"), space_id: id }, other).expect(404);
});
test("cross-session correction retains original value until decision, batch and undo are atomic", async () => {
	const task = await settled(await start("张三90分错2题，李四85分错3题"));
	const id = task.artifacts[0].id;
	const read = async () =>
		(await get(`spaces/${id}/records`)).body.data.items[0];
	const {
		facts: [a, b, c],
	} = await read();
	const related = [b, c].map((f) => ({ id: f.id, expected_revision: 1 }));
	const input = { decision: "confirm", expected_revision: 1, related };
	await post(`facts/${a.id}/resolve`, {
		...input,
		related: [related[0], { id: c.id, expected_revision: 2 }],
	}).expect(409);
	expect((await read()).values).toEqual({});
	await post(`facts/${a.id}/resolve`, input).expect(200);
	const result = await settled(await start("把张三错题数改成3"));
	expect(result.artifacts[0].id).toBe(id);
	expect((await read()).values.f2).toBe(2);
	expect((await read()).facts[2].proposal.value).toBe(3);
	const proposal = (await read()).facts[2].proposal;
	const path = `facts/${c.id}/resolve`;
	await post(path, { decision: "confirm", expected_revision: 2 }).expect(409);
	await post(path, { decision: "confirm", expected_revision: 3 }).expect(200);
	expect((await read()).values.f2).toBe(3);
	await post(path, { decision: "undo", expected_revision: 4 }).expect(200);
	expect((await read()).facts[2].proposal).toEqual(proposal);
	await post(path, { decision: "reject", expected_revision: 5 }).expect(200);
	await post(path, { decision: "undo", expected_revision: 6 }).expect(200);
	expect((await read()).facts[2].proposal).toEqual(proposal);
	await post(path, { decision: "reject", expected_revision: 7 }).expect(200);
	expect((await read()).values.f2).toBe(2);
	const snapshot = async () => (await get("spaces/" + id)).body.data;
	const pathReview = "spaces/" + id + "/review";
	for (const command of ["加一列备注", "删除李四"]) {
		expect((await settled(await start(command))).status).toBe("completed");
		const s = await snapshot();
		const action = {
			id: s.changes[0].id,
			decision: "confirm",
			expected_revision: s.revision,
		};
		await post(pathReview, action, other).expect(404);
		await post(pathReview, action).expect(200);
		await post(pathReview, action).expect(409);
	}
	const archived = await snapshot();
	expect(archived.schemas[0].version).toBe(2);
	expect(archived.records).toHaveLength(1);
	await post(pathReview, {
		id: archived.archived[0].id,
		decision: "restore",
		expected_revision: archived.revision,
	}).expect(200);
	expect((await snapshot()).records).toHaveLength(2);
});
test("model errors terminate without fake results", async () => {
	const failed = await settled(await start("模型故障"));
	expect(failed.status).toBe("failed");
	expect(failed.artifacts).toEqual([]);
});

test("CampusTrace memory is opt-in, private and revision protected", async () => {
	const initial = (await get("trace").expect(200)).body.data;
	const action = {
		op: "preferences",
		value: { ...initial.personal, enabled: true, history: true, budget: 8 },
	};
	const save = { revision: initial.revision, action };
	await post("trace/action", save).expect(200);
	await post("trace/action", save).expect(409);
	await settled(await start("记住：讲解时先给提示"));
	const updated = (await get("trace")).body.data;
	expect(updated.personal.memories).toEqual(["讲解时先给提示"]);
	const { recall, contextFor } = await import("../src/trace.js");
	expect((await contextFor(teacher)).memories).toEqual(["讲解时先给提示"]);
	expect((await recall(teacher, "讲解时先给提示", "")).matches).toHaveLength(1);
	expect((await get("trace", other)).text).not.toContain("讲解时先给提示");
	await post("trace/action", {
		revision: updated.revision,
		action: { op: "preferences", value: initial.personal },
	}).expect(200);
	await expect(recall(teacher, "讲解时先给提示", "")).rejects.toMatchObject({
		status: 403,
	});
});
test("school ownership, scoped proposals, revocation and connector secrets", async () => {
	const registered = await post(
		"auth/register",
		{ username: uid(), password: pw, kind: "school", schoolName: "校迹测试" },
		"",
	).expect(200);
	const owner = registered.headers["set-cookie"][0].split(";")[0];
	const username = uid();
	await post("school/teachers", { username, password: pw }, owner).expect(200);
	const delegated = await login(username);
	const grant = { op: "grant", username, scopes: ["profile"] };
	const apply = (token: string, revision: number, action: object) =>
		post("trace/action", { revision, action }, token);
	await apply(delegated, 0, grant).expect(403);
	await apply(owner, 0, { ...grant, username: teacher.username }).expect(403);
	await apply(owner, 0, grant).expect(200);
	const link = {
		op: "credential",
		kind: "Notion",
		url: "",
		token: randomBytes(24).toString("hex"),
	};
	await apply(delegated, 1, link).expect(403);
	const actor = await db.user.findUniqueOrThrow({ where: { username } });
	const { proposeChange } = await import("../src/trace.js");
	const draft = () =>
		db.$transaction((tx) =>
			proposeChange(tx, actor, { op: "rename", name: "新校名" }),
		);
	await draft();
	const pending = (await get("trace", delegated)).body.data;
	expect(pending.school).toBe("校迹测试");
	const confirm = {
		op: "confirm",
		proposal: pending.proposals[0].id,
		accept: true,
	};
	await apply(owner, 1, confirm).expect(404);
	await apply(delegated, 1, confirm).expect(200);
	await apply(delegated, 1, confirm).expect(404);
	await draft();
	const next = (await get("trace", delegated)).body.data;
	expect(next.school).toBe("新校名");
	await apply(owner, 2, { ...grant, scopes: [] }).expect(200);
	await apply(delegated, 2, {
		...confirm,
		proposal: next.proposals[0].id,
	}).expect(409);
	await expect(draft()).rejects.toMatchObject({ status: 403 });
	const linked = await apply(owner, 3, link).expect(200);
	expect(linked.text).not.toContain(link.token);
	expect(linked.body.data.connectors[0].kind).toBe("Notion");
	await post("trace/read", { kind: "Notion" }, delegated).expect(403);
	await apply(owner, 4, {
		op: "connect",
		kind: "REST",
		url: "https://invalid.example",
	}).expect(403);
	await apply(owner, 4, { op: "disconnect", kind: "Notion" }).expect(200);
});

test("document pages keep tie order, skip tombstones and scope every cursor", async () => {
	const owner = teacher.id,
		prefix = uid(),
		created = new Date(Date.now() + 90_000);
	const ids = Array.from({ length: 9 }, (_, i) => prefix + i);
	await db.document.createMany({
		data: ids.map((id, i) => ({
			id,
			owner,
			kind: "session",
			created,
			body: i > 2 && i < 8 ? { deleted: true } : { title: "page" },
		})),
	});
	const first = (await get("sessions?limit=2").expect(200)).body.data;
	expect(first.items.map((i: { id: string }) => i.id)).toEqual([
		ids[8],
		ids[2],
	]);
	expect(first.next_cursor).toBe(ids[2]);
	const next = (await get("sessions?limit=2&cursor=" + ids[2]).expect(200)).body
		.data;
	expect(next.items.map((i: { id: string }) => i.id)).toEqual([ids[1], ids[0]]);
	await get("sessions?cursor=" + ids[7]).expect(400);
	await get("sessions?cursor=" + ids[0], other).expect(400);
	await get("tasks?cursor=" + ids[0]).expect(400);
	const children = Array.from({ length: 4 }, (_, i) => uid() + i).sort();
	await db.document.createMany({
		data: children.map((id) => ({
			id,
			created,
			kind: "message",
			owner,
			parent: ids[0],
			body: { role: "user", content: "Hi" },
		})),
	});
	const path = "sessions/" + ids[0] + "/messages?limit=2";
	expect((await get(path)).body.data.next_cursor).toBe(children[1]);
	const last = (await get(path + "&cursor=" + children[1]).expect(200)).body
		.data;
	expect(last.next_cursor).toBeNull();
	expect(last.items.map((i: { id: string }) => i.id)).toEqual(
		children.slice(2),
	);
	await get("sessions/" + ids[1] + "/messages?cursor=" + children[0]).expect(
		400,
	);
});
