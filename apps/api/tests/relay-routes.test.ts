import {verifyEconomy} from "./economy-fixture.js";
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
let outsider: { id: string; username: string };
let admin: { id: string; username: string };
let cookieOut = "",
	cookieAdmin = "";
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
	// Each run uses a fresh school. Never clear unrelated fixtures.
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
	// 同校管理员：故意不创建 ClassMember 记录，验证管理员权限解析。
	admin = await make("SCHOOL_ADMIN");
	// 其他学校的教师：用于验证反例样例的跨校隔离。
	{
		const otherSchool = uid();
		const username = uid();
		const user = await db.user.create({
			data: { schoolId: otherSchool, role: "TEACHER", password: await password(pw), username },
		});
		outsider = { id: user.id, username };
	}
	cookieA = await login(teacherA.username);
	cookieB = await login(teacherB.username);
	cookieS1 = await login(student1.username);
	cookieS2 = await login(student2.username);
	cookieS3 = await login(student3.username);
	cookieAdmin = await login(admin.username);
	cookieOut = await login(outsider.username);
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
	// 非负责人不能在需补证时提交佐证
	await post(`classes/${classId}/tasks/${taskId}/actions`, { action: "submit_evidence", evidence: { note: "他人代交" } }, cookieS1, 403);
	// 负责人在需补证后可以补充佐证并重新进入待核验
	const resubmitted = await post(
		`classes/${classId}/tasks/${taskId}/actions`,
		{ action: "submit_evidence", evidence: { note: "补充照片与清单" } },
		cookieS3,
		200,
	);
	expect(resubmitted.body.data.status).toBe("needs_verification");
	// 教师复核通过
	const verified = await post(`classes/${classId}/tasks/${taskId}/actions`, { action: "verify", pass: true }, cookieA, 200);
	expect(verified.body.data.status).toBe("completed");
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

test("草稿规则不替换生效规则，只有激活版本才接管", async () => {
	const v1 = await post(
		`classes/${classId}/rules`,
		{ template: "cleaning-duty", rule: { ...binaryRule3(targetIds()), template: "cleaning-duty", title: "卫生值日 v1" } },
		cookieA,
		200,
	);
	expect(v1.body.data.version).toBe(1);
	expect(v1.body.data.status).toBe("active");
	const draft = await post(
		`classes/${classId}/rules`,
		{ template: "cleaning-duty", status: "draft", rule: { ...binaryRule3(targetIds()), template: "cleaning-duty", title: "卫生值日 草稿" } },
		cookieA,
		200,
	);
	expect(draft.body.data.status).toBe("draft");
	expect(draft.body.data.version).toBe(2);
	// 保存草稿后，生效规则仍为 v1，不回退默认规则
	const still = await get(`classes/${classId}/rules?template=cleaning-duty`, cookieA, 200);
	expect(still.body.data.saved).toBe(true);
	expect(still.body.data.version).toBe(1);
	expect(still.body.data.title).toBe("卫生值日 v1");
	// 激活新版本后接管
	const v3 = await post(
		`classes/${classId}/rules`,
		{ template: "cleaning-duty", rule: { ...binaryRule3(targetIds()), template: "cleaning-duty", title: "卫生值日 v3" } },
		cookieA,
		200,
	);
	expect(v3.body.data.version).toBe(3);
	const active = await get(`classes/${classId}/rules?template=cleaning-duty`, cookieA, 200);
	expect(active.body.data.version).toBe(3);
	expect(active.body.data.title).toBe("卫生值日 v3");
});

test("同校管理员无需成员记录也能列出班级并按班主任解析", async () => {
	const list = await get("classes", cookieAdmin, 200);
	const found = list.body.data.find((c: { id: string }) => c.id === classId);
	expect(found).toBeTruthy();
	expect(found.myRole).toBe("HOMEROOM");
	const detail = await get(`classes/${classId}`, cookieAdmin, 200);
	expect(detail.body.data.id).toBe(classId);
	// 其他学校的管理员/教师不能看到该班级
	const outsiderList = await get("classes", cookieOut, 200);
	expect(outsiderList.body.data.some((c: { id: string }) => c.id === classId)).toBe(false);
	await get(`classes/${classId}`, cookieOut, 403);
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
	// 成员按角色排序：0 教师A、1 教师B、2 提案人学生1、3 学生2、4 学生3（值日班长）
	const members = await get(`classes/${classId}`, cookieA, 200);
	const memberIds = members.body.data.members.map((m: { id: string }) => m.id);
	const proposerMemberId = members.body.data.members.find(
		(m: { userId: string }) => m.userId === student1.id,
	).id;
	// 提案人（按 User.id 判定）不能进入自己的试行组
	const proposerTrial = await post(
		`classes/${classId}/proposals/${proposalId}/trials`,
		{ groupLabel: "提案人自验", memberIds: [proposerMemberId] },
		cookieA,
		409,
	);
	expect(proposerTrial.body.error.code).toBe("PROPOSER_IN_GROUP");
	// 未知成员编号被拒
	const unknownTrial = await post(
		`classes/${classId}/proposals/${proposalId}/trials`,
		{ groupLabel: "未知成员", memberIds: ["not-a-member"] },
		cookieA,
		422,
	);
	expect(unknownTrial.body.error.code).toBe("UNKNOWN_MEMBER");
	// MySQL comparisons may ignore case. A stored member reference must remain canonical.
	await post("classes/"+classId+"/proposals/"+proposalId+"/trials",
		{groupLabel:"别名",memberIds:[memberIds[3].toUpperCase()]},cookieA,422);
	// 停用成员不能参加试行
	await patch(`classes/${classId}/members/${memberIds[3]}`, { active: false }, cookieA, 200);
	const inactiveTrial = await post(
		`classes/${classId}/proposals/${proposalId}/trials`,
		{ groupLabel: "停用成员", memberIds: [memberIds[3]] },
		cookieA,
		422,
	);
	expect(inactiveTrial.body.error.code).toBe("INACTIVE_MEMBER");
	await patch(`classes/${classId}/members/${memberIds[3]}`, { active: true }, cookieA, 200);
	// 两组独立试行：组 1 = 学生2 + 学生3，组 2 = 教师A（均不含提案人）
	const trial1 = await post(
		`classes/${classId}/proposals/${proposalId}/trials`,
		{ groupLabel: "值日组A", memberIds: [memberIds[3], memberIds[4]] },
		cookieA,
		200,
	);
	expect(trial1.body.data.memberIds).toEqual([memberIds[3], memberIds[4]].sort());
	// 同成员重复建组（换组名不换人）被拒
	await post(
		`classes/${classId}/proposals/${proposalId}/trials`,
		{ groupLabel: "值日组A改名", memberIds: [memberIds[3], memberIds[4]] },
		cookieA,
		409,
	);
	const trial2 = await post(
		`classes/${classId}/proposals/${proposalId}/trials`,
		{ groupLabel: "值日组B", memberIds: [memberIds[0]] },
		cookieA,
		200,
	);
	// 完成两次试行并登记工时：两轮复用同一占位人员名与零起点（验证每轮内去重后跨轮汇总）
	// 第 1 轮 12 → 8，第 2 轮 12 → 7：原流程 24、新流程 15、净节省 9 人分钟。
	const min = (m: number) => m * 60000;
	for (const [trial, mins] of [
		[trial1.body.data.id, 8],
		[trial2.body.data.id, 7],
	] as [string, number][]) {
		await post(
			`classes/${classId}/proposals/${proposalId}/trials/${trial}/complete`,
			{
				efforts: [{ person: "验证组", start: 0, end: min(mins), role: "值日组" }],
				original: [{ person: "原流程", start: 0, end: min(12), role: "值日组" }],
				independent: { valid: true, helpRequested: false },
			},
			cookieA,
			200,
		);
	}
	// 试行未满两次不能采纳
	await post(`classes/${classId}/proposals/${proposalId}/transition`, { status: "adopted" }, cookieA, 409);
	await verifyEconomy(api,classId,proposalId,cookieA);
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
	// 缺少班务引用 → 422；班务尚未完成 → 409
	const noRef = await post(
		`classes/${classId}/points/settle`,
		{ kind: "duty", recipientType: "person", recipientId: student1.id, reason: "值日经核验完成" },
		cookieA,
		422,
	);
	expect(noRef.body.error.code).toBe("TASK_REFERENCE_REQUIRED");
	const notDone = await post(
		`classes/${classId}/points/settle`,
		{ kind: "duty", recipientType: "person", recipientId: student1.id, taskId, reason: "值日经核验完成" },
		cookieA,
		409,
	);
	expect(notDone.body.error.code).toBe("TASK_NOT_COMPLETED");
	// 先让班务走完真实生命周期：分派给值日班长 → 接班 → 提交佐证 → 教师核验通过
	const classMembers = await get(`classes/${classId}`, cookieA, 200);
	const monitor = classMembers.body.data.members.find((m: { role: string }) => m.role === "MONITOR");
	await post(`classes/${classId}/tasks/${taskId}/actions`, { action: "assign", assigneeId: monitor.id }, cookieA, 200);
	await post(`classes/${classId}/tasks/${taskId}/actions`, { action: "start" }, cookieS3, 200);
	await post(`classes/${classId}/tasks/${taskId}/actions`, { action: "submit_evidence", evidence: { note: "值日完成" } }, cookieS3, 200);
	await post(`classes/${classId}/tasks/${taskId}/actions`, { action: "verify", pass: true }, cookieA, 200);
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
	const other = (await get(`classes/${classId}/points`, cookieS2)).body.data;
	expect(other.entries).not.toContainEqual(expect.objectContaining({ id: entryId }));
	expect(other.persons).not.toContainEqual(expect.objectContaining({ id: student1.id }));
	await post(`classes/${classId}/points/${entryId}/appeal`, {reason:"not mine"}, cookieS2, 403);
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
	// 汇总口径：已冲正的 +2 与追加的 -2 成对相抵，个人余额为 0（而不是 -2）
	const person = after.body.data.persons.find((p: { id: string }) => p.id === student1.id);
	expect(person?.points ?? 0).toBe(0);
});

test("改进分需提案引用与两次独立试行；验证分需要试行与依据引用", async () => {
	// 缺少提案引用 → 422
	const noProposal = await post(
		`classes/${classId}/points/settle`,
		{ kind: "improvement", recipientType: "group", recipientId: "g1", ruleVersion: "r9", reason: "独立验证通过" },
		cookieA,
		422,
	);
	expect(noProposal.body.error.code).toBe("PROPOSAL_REFERENCE_REQUIRED");
	// 不存在的提案 → 422
	const unknownProposal = await post(
		`classes/${classId}/points/settle`,
		{ kind: "improvement", recipientType: "group", recipientId: "g1", proposalId: "missing-proposal", reason: "独立验证通过" },
		cookieA,
		422,
	);
	expect(unknownProposal.body.error.code).toBe("PROPOSAL_NOT_FOUND");
	// 已完成两轮独立试行的已采纳提案可以结算改进分
	const proposals = await get(`classes/${classId}/proposals`, cookieA, 200);
	const adopted = proposals.body.data.find((p: { status: string }) => p.status === "adopted");
	expect(adopted).toBeTruthy();
	const improvement = await post(
		`classes/${classId}/points/settle`,
		{
			kind: "improvement",
			recipientType: "group",
			recipientId: "g1",
			proposalId: adopted.id,
			reason: "独立验证通过",
		},
		cookieA,
		200,
	);
	expect(improvement.body.data.points).toBe(10);
	expect(improvement.body.data.ruleVersion).toBe(adopted.id);
	expect(improvement.body.data.proposalId).toBe(adopted.id);
	await post("classes/"+classId+"/points/settle", {
		kind:"improvement",recipientType:"group",recipientId:"g1",proposalId:adopted.id,
		ruleVersion:"another-label",reason:"duplicate"
	},cookieB,409);
	const approved = await post(
		`classes/${classId}/points/${improvement.body.data.id}/review`,
		{ approve: true },
		cookieA,
		200,
	);
	expect(approved.body.data.status).toBe("approved");
	const summary = await get(`classes/${classId}/points`, cookieA, 200);
	expect(summary.body.data.groups.find((g: { id: string }) => g.id === "g1")?.points).toBe(10);

	// 验证分缺少试行或依据引用 → 422
	const noVerificationRef = await post(
		`classes/${classId}/points/settle`,
		{ kind: "verification", recipientType: "person", recipientId: student1.id, reason: "独立复现成功" },
		cookieA,
		422,
	);
	expect(noVerificationRef.body.error.code).toBe("VERIFICATION_REFERENCE_REQUIRED");
	const trials = await get(`classes/${classId}/proposals/${adopted.id}/trials`, cookieA, 200);
	expect(trials.body.data.length).toBeGreaterThanOrEqual(2);
	const verification = await post(
		`classes/${classId}/points/settle`,
		{
			kind: "verification",
			recipientType: "person",
			recipientId: student1.id,
			trialId: trials.body.data[0].id,
			eventRef: "repro-1",
			reason: "独立复现成功",
		},
		cookieA,
		200,
	);
	expect(verification.body.data.points).toBe(5);
	const verified = await post(
		`classes/${classId}/points/${verification.body.data.id}/review`,
		{ approve: true },
		cookieA,
		200,
	);
	expect(verified.body.data.status).toBe("approved");
});

test("收益核算：两轮同占位人名、零起点时按轮分别汇总得净节省 9 人分钟", async () => {
	const proposals = await get(`classes/${classId}/proposals`, cookieA, 200);
	const adopted = proposals.body.data.find((p: { status: string }) => p.status === "adopted");
	expect(adopted).toBeTruthy();
	const benefit = await get(`classes/${classId}/benefit?proposalId=${adopted.id}`, cookieA, 200);
	expect(benefit.body.data.status).toBe("complete");
	expect(benefit.body.data.originalMinutes).toBe(24);
	expect(benefit.body.data.revisedMinutes).toBe(15);
	expect(benefit.body.data.netMinutes).toBe(9);
});

test("反例样例：公开与班级记录隔离，读取校验班级归属，创建校验教师权限", async () => {
	const spec = {
		id: "ce-normal",
		scans: targetIds(),
		physical: targetIds(),
		verify: targetIds(),
		truth: true,
	};
	// 其他学校教师不能向本班写入反例
	const crossSchool = await post(
		"relay/counter-examples",
		{ classId, template: "equipment-return", title: "跨校写入", spec, expected: "pass" },
		cookieOut,
		403,
	);
	expect(crossSchool.body.error.code).toBe("NOT_CLASS_MEMBER");
	// 本班学生（非教师）不能创建班级反例
	await post(
		"relay/counter-examples",
		{ classId, template: "equipment-return", title: "学生写入", spec, expected: "pass" },
		cookieS1,
		403,
	);
	// 本班教师创建班级反例
	const created = await post(
		"relay/counter-examples",
		{ classId, template: "equipment-return", title: "班级反例", spec, expected: "pass", source: "reported" },
		cookieA,
		200,
	);
	expect(created.body.data.classId).toBe(classId);
	// 教师创建公开样例（无 classId）
	const publicSample = await post(
		"relay/counter-examples",
		{ template: "equipment-return", title: "公开样例", spec, expected: "pass", source: "synthetic" },
		cookieA,
		200,
	);
	expect(publicSample.body.data.classId).toBeNull();
	// 其他学校教师不带 classId 时只能看到公开样例
	const outPublic = await get("relay/counter-examples?template=equipment-return", cookieOut, 200);
	expect(outPublic.body.data.map((x: { id: string }) => x.id)).toContain(publicSample.body.data.id);
	expect(outPublic.body.data.every((x: { classId: string | null }) => x.classId === null)).toBe(true);
	expect(outPublic.body.data.some((x: { id: string }) => x.id === created.body.data.id)).toBe(false);
	expect(outPublic.body.data.find((x: { id:string }) => x.id===publicSample.body.data.id).confirmedBy).toBeNull();
	// 其他学校教师带 classId 读取班级记录 → 403
	await get(
		`relay/counter-examples?template=equipment-return&classId=${classId}`,
		cookieOut,
		403,
	);
	// 本班成员带 classId 可读到公开样例 + 本班记录
	const inClass = await get(
		`relay/counter-examples?template=equipment-return&classId=${classId}`,
		cookieS1,
		200,
	);
	const ids = inClass.body.data.map((x: { id: string }) => x.id);
	expect(ids).toContain(created.body.data.id);
	expect(ids).toContain(publicSample.body.data.id);
});

test("student roles cannot acquire teacher authority, even on legacy memberships", async () => {
	const path = `classes/${classId}`;
	const member = await db.classMember.findFirstOrThrow({where: {classId, userId:student2.id}});
	await post(path+"/members", { username: student2.username, role:"HOMEROOM" },cookieA,403);
	await patch(path+"/members/"+member.id,{role:"SUBJECT_TEACHER"},cookieA,403);
	await db.classMember.update({where:{id:member.id},data:{role:"HOMEROOM"}});
	try {
		await post(path+"/tasks",{template:"cleaning-duty"},cookieS2,403);
	} finally {
		await db.classMember.update({where:{id:member.id},data:{role:"MEMBER"}});
	}
});

test("assignment visibility, active recipients, stale actions and terminal task states", async () => {
	const path = `classes/${classId}/tasks`;
	const member = await db.classMember.findFirstOrThrow({where:{classId,userId:student1.id}});
	const data = {template:"cleaning-duty",assigneeId:member.id};
	await post(path,{...data,assigneeId:outsider.id},cookieA,422);
	const task = (await post(path,data,cookieA)).body.data;
	const url = path+"/"+task.id;
	expect((await get(path+"?assigneeId="+member.id,cookieS2)).body.data).toEqual([]);
	await get(url,cookieS2,403);
	await get(url,cookieS1);
	await post(url+"/actions",{action:"handover",assigneeId:outsider.id},cookieS1,422);
	await post(url+"/actions",{action:"start",expected_revision:task.revision},cookieS1);
	await post(url+"/actions",{action:"request_help",expected_revision:task.revision},cookieS1,409);
	await post(url+"/actions",{action:"submit_evidence",evidence:{note:"ok"}},cookieS1);
	await post(url+"/actions",{action:"verify",pass:false},cookieA);
	await post(url+"/actions",{action:"verify",pass:true},cookieA,403);
	await post(url+"/actions",{action:"submit_evidence",evidence:{note:"checked"}},cookieS1);
	await post(url+"/actions",{action:"verify",pass:true},cookieA);
	await post(url+"/actions",{action:"rotate",assigneeId:member.id},cookieA,403);
	const final=(await get(url,cookieA)).body.data;
	expect(final.revision).toBe(6);
	expect(final.last_seq).toBe(7);
});

test("proposal transitions and trial results require the authorized reviewer and a live trial", async () => {
	const {rule} = (await get("relay/demo",cookieA)).body.data.rules[3];
	const path = `classes/${classId}/proposals`;
	const proposal=(await post(path,{template:"equipment-return",title:"模拟试行",candidate:rule},cookieS1)).body.data;
	const url=path+"/"+proposal.id;
	await post(url+"/transition",{status:"rejected"},cookieS2,403);
	await post(url+"/transition",{status:"pending_approval"},cookieS1);
	await post(url+"/transition",{status:"trial"},cookieA);
	const member = await db.classMember.findFirstOrThrow({where:{classId,userId:student2.id}});
	const trialInput={groupLabel:"G",memberIds:[member.id]};
	await post(url+"/trials",trialInput,cookieS1,403);
	const trial=(await post(url+"/trials",trialInput,cookieA)).body.data;
	const end=url+"/trials/"+trial.id+"/complete";
	const evidence={efforts:[{person:"G",start:0,end:60000}]};
	await post(end,evidence,cookieS1,403);
	await post(url+"/transition",{status:"paused"},cookieA);
	await post(end,evidence,cookieA,409);
	await post(url+"/transition",{status:"trial"},cookieA);
	const results=await Promise.all([cookieA,cookieB].map(token=>request(api).post("/api/v1/"+end).set(headers).set("Cookie",token).send(evidence)));
	expect(results.map(x=>x.status).sort()).toEqual([200,409]);
});

test("idempotent duty creation with a racing request and payload conflict", async () => {
	const url = `classes/${classId}/tasks`;
	const input = {template:"cleaning-duty",client_request_id:uid()};
	const results = await Promise.all([post(url,input,cookieA),post(url,input,cookieA)]);
	expect(results[0].body.data.id).toBe(results[1].body.data.id);
	expect(results[0].body.data.last_seq).toBe(1);
	await post(url,{...input,title:"different"},cookieA,409);
});
test("concurrent settlements, decisions, protected appeals and bounded keys", async () => {
	const path = `classes/${classId}/points`;
	const input = {kind:"public",recipientType:"class",recipientId:classId,ruleVersion:"1",eventRef:uid(),reason:"fixture"};
	const responses=await Promise.all(Array.from({length:8},()=>post(path+"/settle",input,cookieA)));
	const id=responses[0].body.data.id;
	expect(new Set(responses.map(r=>r.body.data.id)).size).toBe(1);
	await post(path+"/settle",{...input,points:9},cookieA,409);
	const race=async (url:string,body:object) => {
		const results=await Promise.all([cookieA,cookieB].map(token=>request(api).post("/api/v1/"+url).set(headers).set("Cookie",token).send(body)));
		expect(results.map(r=>r.status).sort()).toEqual([200,409]);
	};
	await race(path+"/"+id+"/review",{approve:true});
	const appealPath=path+"/"+id+"/appeal";
	const dispute=(await post(appealPath,{reason:"wrong entry"},cookieS1)).body.data;
	await post(appealPath,{reason:"replace"},cookieS2,409);
	await race(path+"/appeals/"+dispute.id+"/decide",{decision:"upheld",reason:"confirmed"});
	const reversal=await db.pointLedger.findFirstOrThrow({where:{reversingOf:id}});
	const original=await db.pointLedger.findUniqueOrThrow({where:{id}});
	expect(original.reversedBy).toBe(reversal.id);
	expect(await db.pointLedger.count({where:{reversingOf:id}})).toBe(1);
	await post(path+"/"+reversal.id+"/appeal",{reason:"reverse again"},cookieS2,409);
	const long={...input,ruleVersion:"v".repeat(100),eventRef:"数".repeat(100)};
	const extra=(await post(path+"/settle",long,cookieA)).body.data;
	await post(path+"/"+extra.id+"/review",{approve:true},cookieB);
	const appeal=(await post(path+"/"+extra.id+"/appeal",{reason:"check"},cookieS1)).body.data;
	await post(path+"/appeals/"+appeal.id+"/decide",{decision:"rejected",reason:"verified"},cookieB);
	await post(path+"/"+extra.id+"/appeal",{reason:"reopen"},cookieS1,409);
	expect((await db.pointAppeal.findUniqueOrThrow({where:{id:appeal.id}})).status).toBe("resolved");
});

test("balances cover the entire ledger, independent of the history window",async()=>{
	const path=`classes/${classId}/points`;
	const ref = uid();
	const room = await db.classRoom.findUniqueOrThrow({where:{id:classId}});
	await db.pointLedger.createMany({data:Array.from({length:205},(_,i)=>({
		schoolId:room.schoolId,classId,kind:"improvement",recipientType:"group",recipientId:ref,
		points:1,status:"approved",operatorId:teacherA.id,businessKey:ref+"-"+i,reason:"fixture",evidence:{},
	}))});
	const summary=(await get(path,cookieA)).body.data;
	expect(summary.entries.length).toBeLessThanOrEqual(200);
	expect(summary.groups.find((g:{id:string})=>g.id===ref).points).toBe(205);
});

test("partial class changes preserve timezone and enforce membership", async () => {
	const path = "classes/" + classId;
	await patch(path,{timezone:"Europe/Paris"},cookieA);
	await patch(path,{grade:"九年级"},cookieS1,403);
	await patch(path,{grade:"九年级"},cookieB);
	expect((await get(path,cookieA)).body.data.timezone).toBe("Europe/Paris");
	await patch(path,{timezone:"Asia/Shanghai"},cookieOut,403);
	await post(path+"/members",{username:admin.username,role:"HOMEROOM"},cookieA,403);
});
test("rule inputs are bounded before recursive parsing", async () => {
	let expression:object = {op:"manual",key:"review"};
	for (let i=0;i<50;i++) expression={op:"not",item:expression};
	const rule = {...binaryRule3(targetIds()),checks:[expression]};
	await post("relay/verify",{rule},cookieA,422);
	await post("classes/"+classId+"/rules",{rule,template:rule.template},cookieA,422);
	await post("relay/verify",{rule:binaryRule3(targetIds()),targetItems:["one","one"]},cookieA,422);
});
