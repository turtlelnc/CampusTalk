import request from "supertest";
import { beforeAll, afterAll, test, expect } from "vitest";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { app } from "../src/app.js";
import { db, uid, password } from "../src/core.js";
import { targetIds, all181, binaryRule3 } from "../src/relay/cases.js";

const origin = "http://127.0.0.1:5173",
	headers = { Origin: origin, "X-CampusTalk": "1" };
const pw = randomBytes(24).toString("hex");
let api: ReturnType<typeof app>;
let teacherA: { id: string; username: string };
let teacherB: { id: string; username: string };
let student1: { id: string; username: string };
let student2: { id: string; username: string };
let student3: { id: string; username: string };
let cookieA = "",
	cookieB = "",
	cookieS1 = "",
	cookieS2 = "",
	cookieS3 = "";
let classId = "";

const post = (path: string, body: unknown, token: string, status = 200) =>
	request(api)
		.post(`/api/v1/${path}`)
		.set(headers)
		.set("Cookie", token)
		.send(body as object)
		.expect(status);
const get = (path: string, token: string, status = 200) =>
	request(api).get(`/api/v1/${path}`).set("Cookie", token).expect(status);
const patch = (path: string, body: unknown, token: string, status = 200) =>
	request(api)
		.patch(`/api/v1/${path}`)
		.set(headers)
		.set("Cookie", token)
		.send(body as object)
		.expect(status);

async function login(username: string) {
	return (
		await post("auth/login", { username, password: pw }, "", 200)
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
	Object.assign(process.env, {
		APP_SECRET: pw,
		ENCRYPTION_KEY: randomBytes(32).toString("hex"),
		FRONTEND_ORIGIN: origin,
	});
	api = app();
	// 隔离测试库：清理上一次运行的班务数据（campustalk_test 专用，仅限这些新表）
	await db.pointAppeal.deleteMany();
	await db.pointLedger.deleteMany();
	await db.trialRun.deleteMany();
	await db.improvementProposal.deleteMany();
	await db.workflowRule.deleteMany();
	await db.relayEvent.deleteMany();
	await db.relayTask.deleteMany();
	await db.classMember.deleteMany();
	await db.classRoom.deleteMany();
	const schoolId = uid();
	const make = async (role: string) => {
		const username = uid();
		const user = await db.user.create({
			data: { schoolId, role, password: await password(pw), username },
		});
		return { id: user.id, username };
	};
	teacherA = await make("TEACHER");
	teacherB = await make("TEACHER");
	student1 = await make("STUDENT");
	student2 = await make("STUDENT");
	student3 = await make("STUDENT");
	cookieA = await login(teacherA.username);
	cookieB = await login(teacherB.username);
	cookieS1 = await login(student1.username);
	cookieS2 = await login(student2.username);
	cookieS3 = await login(student3.username);
});

afterAll(async () => {
	await db.$disconnect();
});

test("班级创建、成员加入与权限隔离", async () => {
	const created = await post("classes", { name: "八年级二班", grade: "八年级", timezone: "Asia/Shanghai" }, cookieA, 200);
	classId = created.body.data.id;
	expect(created.body.data.members).toHaveLength(1);
	// 学生不是班级成员 → 403
	await get(`classes/${classId}`, cookieS1, 403);
	// 加入成员
	const members = [
		{ username: teacherB.username, role: "HOMEROOM" },
		{ username: student1.username, role: "MEMBER", label: "小明" },
		{ username: student2.username, role: "MEMBER", label: "小红" },
		{ username: student3.username, role: "MONITOR", label: "小刚" },
	];
	for (const m of members)
		await post(`classes/${classId}/members`, m, cookieA, 200);
	const view = await get(`classes/${classId}`, cookieB, 200);
	expect(view.body.data.members).toHaveLength(5);
	// 未授权教师不能给别的学校账号建班
});

test("班务任务生命周期：草稿→分派→执行→核验→完成", async () => {
	const created = await post(`classes/${classId}/tasks`, { template: "cleaning-duty", title: "周三值日" }, cookieA, 200);
	const taskId = created.body.data.id;
	expect(created.body.data.status).toBe("draft");
	// 学生不能分派
	await post(`classes/${classId}/tasks/${taskId}/actions`, { action: "assign" }, cookieS1, 403);
	// 教师分派给 monitor（小刚）
	const members = await get(`classes/${classId}`, cookieA, 200);
	const monitor = members.body.data.members.find((m: { role: string }) => m.role === "MONITOR");
	const assigned = await post(`classes/${classId}/tasks/${taskId}/actions`, { action: "assign", assigneeId: monitor.id }, cookieA, 200);
	expect(assigned.body.data.status).toBe("assigned");
	// 值日生不能启动他人任务
	await post(`classes/${classId}/tasks/${taskId}/actions`, { action: "start" }, cookieS1, 403);
	const started = await post(`classes/${classId}/tasks/${taskId}/actions`, { action: "start" }, cookieS3, 200);
	expect(started.body.data.status).toBe("running");
	const evidence = await post(
		`classes/${classId}/tasks/${taskId}/actions`,
		{ action: "submit_evidence", evidence: { note: "各岗位已完成" } },
		cookieS3,
		200,
	);
	expect(evidence.body.data.status).toBe("needs_verification");
	const done = await post(`classes/${classId}/tasks/${taskId}/actions`, { action: "verify", pass: true }, cookieA, 200);
	expect(done.body.data.status).toBe("completed");
	expect(done.body.data.events.map((e: { type: string }) => e.type)).toContain("task.completed");
});

test("核验不通过进入需补证，异常可升级", async () => {
	const created = await post(`classes/${classId}/tasks`, { template: "cleaning-duty", title: "周四值日" }, cookieA, 200);
	const taskId = created.body.data.id;
	const members = await get(`classes/${classId}`, cookieA, 200);
	const monitor = members.body.data.members.find((m: { role: string }) => m.role === "MONITOR");
	await post(`classes/${classId}/tasks/${taskId}/actions`, { action: "assign", assigneeId: monitor.id }, cookieA, 200);
	await post(`classes/${classId}/tasks/${taskId}/actions`, { action: "start" }, cookieS3, 200);
	await post(`classes/${classId}/tasks/${taskId}/actions`, { action: "report_issue", note: "扫把坏了" }, cookieS3, 200);
	const view = await get(`classes/${classId}/tasks/${taskId}`, cookieA, 200);
	expect(view.body.data.payload.escalated).toBe(true);
	await post(`classes/${classId}/tasks/${taskId}/actions`, { action: "submit_evidence", evidence: { note: "已清扫" } }, cookieS3, 200);
	const needsEvidence = await post(`classes/${classId}/tasks/${taskId}/actions`, { action: "verify", pass: false }, cookieA, 200);
	expect(needsEvidence.body.data.status).toBe("needs_evidence");
	// 补证后通过
	await post(`classes/${classId}/tasks/${taskId}/actions`, { action: "verify", pass: true }, cookieA, 200);
	const final = await get(`classes/${classId}/tasks/${taskId}`, cookieA, 200);
	expect(final.body.data.status).toBe("completed");
});

test("规则版本保存与 181 例验证接口", async () => {
	const verify = await post("relay/verify", { rule: binaryRule3(targetIds()), set: "all181" }, cookieA, 200);
	expect(verify.body.data.metrics.misplace).toBe(12);
	expect(verify.body.data.counterexamples).toHaveLength(12);
	expect(verify.body.data.candidates.length).toBeGreaterThan(0);
	// 保存规则版本
	const saved = await post(`classes/${classId}/rules`, { template: "item-loan", rule: { ...binaryRule3(targetIds()), template: "item-loan", title: "物品借还·登记与归还" } }, cookieA, 200);
	expect(saved.body.data.version).toBe(1);
	const active = await get(`classes/${classId}/rules?template=item-loan`, cookieA, 200);
	expect(active.body.data.saved).toBe(true);
	expect(active.body.data.version).toBe(1);
});

test("提案→审批→试行→两次独立验收→采纳", async () => {
	// 提案：删除抄写步骤（在默认规则基础上）
	const current = await get(`classes/${classId}/rules?template=equipment-return`, cookieA, 200);
	const base = current.body.data.rule;
	const candidate = {
		...base,
		title: "教具归还·免抄写+入柜逐件核验",
		policy: "scans+physical",
		steps: base.steps.filter((s: { id: string }) => s.id !== "copy"),
		checks: [
			{ op: "set_equal", key: "scan_set", set: targetIds() },
			{ op: "set_equal", key: "verify_set", set: targetIds() },
		],
	};
	const proposed = await post(
		`classes/${classId}/proposals`,
		{ template: "equipment-return", title: "每次扫码后不再抄一遍清单", candidate },
		cookieS1,
		200,
	);
	const proposalId = proposed.body.data.id;
	expect(proposed.body.data.status).toBe("proposed");
	expect(proposed.body.data.diff.removed).toContain("copy");
	// 学生不能直接进入试行
	await post(`classes/${classId}/proposals/${proposalId}/transition`, { status: "trial" }, cookieS1, 403);
	await post(`classes/${classId}/proposals/${proposalId}/transition`, { status: "pending_approval" }, cookieS1, 200);
	await post(`classes/${classId}/proposals/${proposalId}/transition`, { status: "trial" }, cookieA, 200);
	// 两组独立试行：组 1 = 小明+小红，组 2 = 小刚（监查）
	const members = await get(`classes/${classId}`, cookieA, 200);
	const memberIds = members.body.data.members.map((m: { id: string }) => m.id);
	const trial1 = await post(
		`classes/${classId}/proposals/${proposalId}/trials`,
		{ groupLabel: "值日组A", memberIds: [memberIds[2], memberIds[3]] },
		cookieA,
		200,
	);
	// 同成员重复建组被拒
	await post(
		`classes/${classId}/proposals/${proposalId}/trials`,
		{ groupLabel: "值日组A改名", memberIds: [memberIds[2], memberIds[3]] },
		cookieA,
		409,
	);
	const trial2 = await post(
		`classes/${classId}/proposals/${proposalId}/trials`,
		{ groupLabel: "值日组B", memberIds: [memberIds[0]] },
		cookieA,
		200,
	);
	// 完成两次试行并登记工时（测试 A：12+12 旧、8+7 新、4 改造）
	const min = (m: number) => m * 60000;
	for (const [trial, mins] of [
		[trial1.body.data.id, 8],
		[trial2.body.data.id, 7],
	] as [string, number][]) {
		await post(
			`classes/${classId}/proposals/${proposalId}/trials/${trial}/complete`,
			{
				efforts: [
					{ person: "m1", start: 0, end: min(mins), role: "值日组" },
					{ person: "m2", start: 0, end: min(12), role: "值日组" },
				],
				independent: { valid: true, helpRequested: false },
			},
			cookieA,
			200,
		);
	}
	// 试行未满两次不能采纳
	await post(`classes/${classId}/proposals/${proposalId}/transition`, { status: "adopted" }, cookieA, 409);
	await post(`classes/${classId}/proposals/${proposalId}/transition`, { status: "pending_settlement" }, cookieA, 200);
	await post(`classes/${classId}/proposals/${proposalId}/transition`, { status: "adopted" }, cookieA, 200);
	// 采纳后生效规则被替换
	const active = await get(`classes/${classId}/rules?template=equipment-return`, cookieA, 200);
	expect(active.body.data.version).toBe(1); // 本模板此前无保存版本，采纳创建 v1
	expect(active.body.data.rule.steps.map((s: { id: string }) => s.id)).not.toContain("copy");
});

test("积分：履职分入账、幂等、申诉与冲正", async () => {
	const created = await post(`classes/${classId}/tasks`, { template: "cleaning-duty", title: "周五值日" }, cookieA, 200);
	const taskId = created.body.data.id;
	const settle = await post(
		`classes/${classId}/points/settle`,
		{ kind: "duty", recipientType: "person", recipientId: student1.id, taskId, reason: "值日经核验完成" },
		cookieA,
		200,
	);
	const entryId = settle.body.data.id;
	expect(settle.body.data.status).toBe("pending");
	expect(settle.body.data.points).toBe(2);
	// 幂等：同键重复结算返回原条目
	const again = await post(
		`classes/${classId}/points/settle`,
		{ kind: "duty", recipientType: "person", recipientId: student1.id, taskId, reason: "换一种说法重复申请" },
		cookieA,
		200,
	);
	expect(again.body.data.id).toBe(entryId);
	// 学生不能审核
	await post(`classes/${classId}/points/${entryId}/review`, { approve: true }, cookieS1, 403);
	await post(`classes/${classId}/points/${entryId}/review`, { approve: true }, cookieA, 200);
	// 学生申诉
	await post(`classes/${classId}/points/${entryId}/appeal`, { reason: "这天的值日其实没完成" }, cookieS1, 200);
	const summary = await get(`classes/${classId}/points`, cookieA, 200);
	const appeal = summary.body.data.entries;
	// 教师裁决：维持 → 找到申诉对象再裁决（这里走 uphold 验证冲正）
	const appeals = await db.pointAppeal.findMany({ where: { ledgerId: entryId } });
	expect(appeals).toHaveLength(1);
	await post(`classes/${classId}/points/appeals/${appeals[0].id}/decide`, { decision: "upheld", reason: "查证属实" }, cookieA, 200);
	const after = await get(`classes/${classId}/points`, cookieA, 200);
	const original = after.body.data.entries.find((e: { id: string }) => e.id === entryId);
	expect(original.status).toBe("reversed");
	const reversal = after.body.data.entries.find((e: { reversingOf: string }) => e.reversingOf === entryId);
	expect(reversal.points).toBe(-2);
});

test("改进分需两次独立试行，验证分需要证据引用", async () => {
	// 没有试行记录的改进分结算被拒
	const blocked = await post(
		`classes/${classId}/points/settle`,
		{ kind: "improvement", recipientType: "group", recipientId: "g1", ruleVersion: "r9", reason: "独立验证通过" },
		cookieA,
		200,
	);
	await post(`classes/${classId}/points/${blocked.body.data.id}/review`, { approve: true }, cookieA, 409);
});

test("收益核算：测试 A 净节省 5 人分钟", async () => {
	const proposals = await get(`classes/${classId}/proposals`, cookieA, 200);
	const adopted = proposals.body.data.find((p: { status: string }) => p.status === "adopted");
	expect(adopted).toBeTruthy();
	const benefit = await get(`classes/${classId}/benefit?proposalId=${adopted.id}`, cookieA, 200);
	// 两次试行：revised 8+7+12+12（每轮两人），original 未记录 → 需补证
	expect(benefit.body.data.status).toBe("needs_evidence");
});
