import { createServer } from "node:http";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, expect, test } from "vitest";
import { app } from "../src/app.js";
import { db, password, uid, digest, seal } from "../src/core.js";
import * as c from "../../../packages/contracts/src/learning.js";

const origin = "http://127.0.0.1:5173";
const headers = { Origin: origin, "X-CampusTalk": "1" };
let api: ReturnType<typeof app>;
let fixtureUrl = "";
const msh = { revision: 1, prompt: "2x + 1 = 7", reviewed: 2 };

const fixture = createServer((req, res) => {
	const send = (status: number, value: unknown) => {
		res.writeHead(status, { "Content-Type": "application/json" });
		res.end(JSON.stringify(value));
	};
	const path = req.url ?? "";
	if (path === "/api/me") return send(200, { id: "u", role: "teacher", school_id: "external" });
	if (path === "/api/teaching/assignments")
		return send(200, [{ id: "hw", title: "作业一", subject: "数学", created_at: "2027-01-01" }]);
	if (path === "/api/teaching/assignments/hw")
		return send(200, {
			stats: {
				revision: msh.revision,
				assignment: { id: "hw", title: "作业一", subject: "数学" },
				overview: { reviewedCount: msh.reviewed, pendingCount: 0, mistakeCount: 3 },
				highFrequencyQuestions: [
					{
						number: 1,
						prompt: msh.prompt,
						knowledgeTitle: "一元一次方程",
						wrongCount: 2,
						studentDetails: [{ studentKey: "ext-s1" }, { studentKey: "ext-s2" }],
					},
					{
						number: 2,
						prompt: "3x = 9",
						knowledgeTitle: "",
						wrongCount: 1,
						studentDetails: [{ studentKey: "ext-s1" }],
					},
				],
				knowledgePoints: [{ title: "一元一次方程", correctRate: 0.5 }],
				reasonDistribution: [{ count: 2, label: "粗心" }],
			},
		});
	return send(404, { error: "not found" });
});

beforeAll(async () => {
	const target = new URL(process.env.DATABASE_URL ?? "");
	if (
		target.protocol !== "mysql:" ||
		target.pathname !== "/campustalk_test" ||
		!["127.0.0.1", "localhost"].includes(target.hostname) ||
		target.searchParams.has("socket")
	)
		throw Error("Isolated MySQL required");
	fixture.listen(0, "127.0.0.1");
	await once(fixture, "listening");
	fixtureUrl = "http://127.0.0.1:" + (fixture.address() as { port: number }).port;
	Object.assign(process.env, {
		APP_SECRET: randomBytes(32).toString("hex"),
		ENCRYPTION_KEY: randomBytes(32).toString("hex"),
		FRONTEND_ORIGIN: origin,
		MSH_BASE_URL: fixtureUrl,
	});
	api = app();
});

afterAll(async () => {
	fixture.closeAllConnections();
	fixture.close();
	await db.$disconnect();
});

type Role = "TEACHER" | "STUDENT" | "PARENT";
async function actor(role: Role, schoolId = uid()) {
	const username = uid();
	const user = await db.user.create({
		data: {
			username,
			schoolId,
			role,
			password: await password(randomBytes(16).toString("hex")),
		},
	});
	const token = randomBytes(32).toString("hex");
	await db.session.create({
		data: { owner: user.id, hash: digest(token), expires: new Date(Date.now() + 3600000) },
	});
	return { user, username, cookie: "ct=" + token };
}
async function makeClass(teacherSchool: string, teacherId: string, name: string) {
	const classId = uid();
	await db.classRoom.create({
		data: {
			id: classId,
			schoolId: teacherSchool,
			name,
			createdBy: teacherId,
			members: { create: { userId: teacherId, role: "HOMEROOM", label: "教师" } },
		},
	});
	return classId;
}
const post = (path: string, body: object, cookie: string, status = 200) =>
	request(api)
		.post("/api/v1" + path)
		.set(headers)
		.set("Cookie", cookie)
		.send(body)
		.expect(status);
const get = (path: string, cookie: string, status = 200) =>
	request(api).get("/api/v1" + path).set("Cookie", cookie).expect(status);

test("membership expiry, reactivation and deactivation revoke old family consent and audit each link", async () => {
	const schoolId = uid();
	const teacher = await actor("TEACHER", schoolId);
	const student = await actor("STUDENT", schoolId);
	const parent = await actor("PARENT", schoolId);
	const classId = await makeClass(schoolId, teacher.user.id, "监护撤销演练班");
	const future = new Date(Date.now() + 2 * 86400000).toISOString();
	const later = new Date(Date.now() + 3 * 86400000).toISOString();
	const past = new Date(Date.now() - 1000).toISOString();
	const memberPath = "/classes/" + classId + "/members";
	const invitePath = "/classes/" + classId + "/learning/invite";
	const feedPath = "/classes/" + classId + "/learning?childId=" + student.user.id;
	const added = await post(memberPath, { username: student.username, role: "MEMBER", untilAt: future }, teacher.cookie);
	const memberId = added.body.data.id as string;
	const invite = (await post(invitePath, { studentId: student.user.id, parentUsername: parent.username, verified: true }, teacher.cookie)).body.data as { id: string; code: string };
	await post("/learning/accept", { code: invite.code }, parent.cookie);
	await get(feedPath, parent.cookie);
	const original = await db.familyLink.findUniqueOrThrow({ where: { id: invite.id } });

	// Renewing before the term expires keeps the existing consent and revision.
	await post(memberPath, { username: student.username, role: "MEMBER", untilAt: later }, teacher.cookie);
	const renewed = await db.familyLink.findUniqueOrThrow({ where: { id: invite.id } });
	expect(renewed).toMatchObject({ state: "active", revision: original.revision });
	await get(feedPath, parent.cookie);

	// Natural expiry blocks access; re-enrolling must not silently restore the old link.
	await db.classMember.update({ where: { id: memberId }, data: { untilAt: new Date(Date.now() - 1000) } });
	await get(feedPath, parent.cookie, 403);
	await post(memberPath, { username: student.username, role: "MEMBER", untilAt: future }, teacher.cookie);
	const revoked = await db.familyLink.findUniqueOrThrow({ where: { id: invite.id } });
	expect(revoked).toMatchObject({ state: "revoked", tokenHash: null, revision: original.revision + 1 });
	expect(await db.audit.count({ where: { target: invite.id, action: "family.revoked", owner: teacher.user.id } })).toBe(1);
	await get(feedPath, parent.cookie, 403);
	await post("/learning/accept", { code: invite.code }, parent.cookie, 403);
	expect((await get("/learning/workspace", parent.cookie)).body.data.links).toEqual([]);

	// Only a fresh invitation accepted by the bound parent restores access.
	const fresh = (await post(invitePath, { studentId: student.user.id, parentUsername: parent.username, verified: true }, teacher.cookie)).body.data as { id: string; code: string };
	await post("/learning/accept", { code: invite.code }, parent.cookie, 403);
	await post("/learning/accept", { code: fresh.code }, parent.cookie);
	await get(feedPath, parent.cookie);

	// Explicit deactivation revokes and audits the link; reactivation still requires a new code.
	const before = await db.audit.count({ where: { target: fresh.id, action: "family.revoked" } });
	await request(api)
		.patch("/api/v1/classes/" + classId + "/members/" + memberId)
		.set(headers)
		.set("Cookie", teacher.cookie)
		.send({ active: false })
		.expect(200);
	expect((await db.familyLink.findUniqueOrThrow({ where: { id: fresh.id } })).state).toBe("revoked");
	expect(await db.audit.count({ where: { target: fresh.id, action: "family.revoked" } })).toBe(before + 1);
	await post(memberPath, { username: student.username, role: "MEMBER", untilAt: future }, teacher.cookie);
	await get(feedPath, parent.cookie, 403);
	const second = (await post(invitePath, { studentId: student.user.id, parentUsername: parent.username, verified: true }, teacher.cookie)).body.data as { id: string; code: string };
	await post("/learning/accept", { code: fresh.code }, parent.cookie, 403);
	await post("/learning/accept", { code: second.code }, parent.cookie);
	await get(feedPath, parent.cookie);

	// Setting an already-expired term on an active member revokes immediately.
	await post(memberPath, { username: student.username, role: "MEMBER", untilAt: past }, teacher.cookie);
	expect((await db.familyLink.findUniqueOrThrow({ where: { id: second.id } })).state).toBe("revoked");
	expect((await db.familyLink.findUniqueOrThrow({ where: { id: second.id } })).tokenHash).toBeNull();
	await get(feedPath, parent.cookie, 403);
});

test("activity replay reports the current revision without repeating writes or audits", async () => {
	const schoolId = uid();
	const teacher = await actor("TEACHER", schoolId);
	const student = await actor("STUDENT", schoolId);
	const classId = await makeClass(schoolId, teacher.user.id, "学习重放演练班");
	await post("/classes/" + classId + "/members", { username: student.username, role: "MEMBER" }, teacher.cookie);
	const draft = {
		source: { kind: "manual" as const, reference: uid() },
		title: "课后练习",
		topic: "一元一次方程",
		studentIds: [student.user.id],
		original: { question: "2x + 1 = 7", answer: "3" },
		variant: { question: "3x + 1 = 13", answer: "4" },
		hints: ["先移项", "两边再除以系数"],
		teacherNote: "教师内部记录",
		studentNote: "学生行动建议",
		familyNote: "家庭支持建议",
		nextUpdate: new Date(Date.now() + 86400000).toISOString(),
	};
	const previewPath = "/classes/" + classId + "/learning/preview";
	const preview = c.preview.parse((await post(previewPath, draft, teacher.cookie)).body.data);
	const event = (await post("/classes/" + classId + "/learning/publish", { draft, preview: preview.preview, client_request_id: uid() }, teacher.cookie)).body.data as { id: string };
	const actions = "/classes/" + classId + "/learning/" + event.id + "/actions";
	const first = { expected_revision: 1, client_request_id: uid(), action: { kind: "attempt", answer: "3" } };
	const one = await post(actions, first, student.cookie);
	expect(one.body.data.revision).toBe(2);
	const second = { expected_revision: 2, client_request_id: uid(), action: { kind: "hint" } };
	expect((await post(actions, second, student.cookie)).body.data.revision).toBe(3);
	const replay = await post(actions, first, student.cookie);
	expect(replay.body.data).toEqual({ id: one.body.data.id, revision: 3 });
	const recipient = await db.learningRecipient.findUniqueOrThrow({ where: { id: one.body.data.id } });
	expect(recipient.revision).toBe(3);
	expect(await db.audit.count({ where: { target: recipient.id, action: "learning.attempt" } })).toBe(1);
	expect(await db.audit.count({ where: { target: recipient.id, action: "learning.hint" } })).toBe(1);
});

test("authorized MSH metadata import validates the source, hides student details and publishes with proof", async () => {
	const schoolId = uid();
	const teacher = await actor("TEACHER", schoolId);
	const student = await actor("STUDENT", schoolId);
	const parent = await actor("PARENT", schoolId);
	const classId = await makeClass(schoolId, teacher.user.id, "MSH 导入演练班");
	await post("/classes/" + classId + "/members", { username: student.username, role: "MEMBER" }, teacher.cookie);
	await db.identity.create({
		data: {
			owner: teacher.user.id,
			schoolId,
			system: "MSH",
			externalUserId: "u",
			externalRole: "teacher",
			credential: seal("teacher", teacher.user.id + "MSH"),
			externalScope: {
				school: "external",
				classes: [{
					id: classId,
					externalId: "ext-class",
					label: "校外演练班",
					assignments: ["hw"],
					students: [
						{ id: "s1", externalId: "ext-s1" },
						{ id: "s2", externalId: "ext-s2" },
					],
				}],
			},
		},
	});
	msh.revision = 1;
	msh.prompt = "2x + 1 = 7";
	msh.reviewed = 2;
	const homeworkPath = "/classes/" + classId + "/learning/homework";
	const list = await get(homeworkPath, teacher.cookie);
	expect(list.body.data).toEqual({ items: [{ id: "hw", name: "作业一" }] });
	const hw = await get(homeworkPath + "?assignmentId=hw", teacher.cookie);
	expect(hw.text).not.toContain("ext-s1");
	expect(hw.text).not.toContain("ext-s2");
	const parsed = c.homework.parse(hw.body.data);
	expect(parsed.revision).toMatch(/^[a-f0-9]{64}$/);
	expect(parsed.questions).toEqual([
		{ number: 1, prompt: "2x + 1 = 7", topic: "一元一次方程", students: 2 },
		{ number: 2, prompt: "3x = 9", topic: "", students: 1 },
	]);
	await get(homeworkPath + "?assignmentId=other", teacher.cookie, 403);
	await get(homeworkPath + "?assignmentId=hw", student.cookie, 403);
	await get(homeworkPath + "?assignmentId=hw", parent.cookie, 403);
	msh.reviewed = 0;
	const empty = await get(homeworkPath + "?assignmentId=hw", teacher.cookie, 409);
	expect(empty.body.error.code).toBe("NO_REVIEWED_DATA");
	msh.reviewed = 2;

	const draft = {
		source: { kind: "MSH" as const, assignmentId: "hw", number: 1, revision: parsed.revision },
		title: "作业反馈",
		topic: "一元一次方程",
		studentIds: [student.user.id],
		original: { question: "2x + 1 = 7", answer: "3" },
		variant: { question: "3x + 1 = 13", answer: "4" },
		hints: ["先移项", "两边再除以系数"],
		teacherNote: "教师内部记录",
		studentNote: "学生行动建议",
		familyNote: "家庭支持建议",
		nextUpdate: new Date(Date.now() + 86400000).toISOString(),
	};
	const previewPath = "/classes/" + classId + "/learning/preview";
	const preview = c.preview.parse((await post(previewPath, draft, teacher.cookie)).body.data);
	msh.revision = 2;
	const changedRevision = await post(previewPath, draft, teacher.cookie, 409);
	expect(changedRevision.body.error.code).toBe("SOURCE_CHANGED");
	msh.revision = 1;
	msh.prompt = "2x + 1 = 8";
	const changedPrompt = await post(previewPath, draft, teacher.cookie, 409);
	expect(changedPrompt.body.error.code).toBe("SOURCE_CHANGED");
	msh.prompt = "2x + 1 = 7";
	const again = await post(previewPath, draft, teacher.cookie);
	expect(again.body.data.preview).toBe(preview.preview);
	const published = await post(
		"/classes/" + classId + "/learning/publish",
		{ draft, preview: preview.preview, client_request_id: uid() },
		teacher.cookie,
	);
	const feed = c.feed.parse((await get("/classes/" + classId + "/learning", teacher.cookie)).body.data);
	const item = feed.items.find((row) => row.id === published.body.data.id);
	expect(item).toMatchObject({
		role: "teacher",
		proof: { kind: "MSH", status: "reviewed_import", method: "reviewed_question", reference: "hw #1" },
	});
	const stored = await db.learningEvent.findUniqueOrThrow({ where: { id: published.body.data.id } });
	expect(JSON.stringify(stored.content)).not.toContain("ext-s1");
});
