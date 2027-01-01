// Run against isolated upstream source checkouts only. No production credentials.
import { spawn } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { setTimeout as wait } from "node:timers/promises";
import assert from "node:assert/strict";
import { locate, mutate } from "../src/intelligence.js";
import { execute } from "../src/tools.js";
import { decide } from "../src/approval.js";
import { EvidenceRegistry } from "../src/memory.js";
import { db, uid, seal, create, get } from "../src/core.js";
import { connect } from "../src/campus.js";
const target = new URL(process.env.DATABASE_URL ?? "");
assert(
	target.pathname === "/campustalk_test" && target.hostname === "127.0.0.1",
);
const [h, m] = process.argv.slice(2);
assert(h && m);
process.env.APP_SECRET = randomBytes(32).toString("hex");
process.env.FRONTEND_ORIGIN = "http://localhost:5173";
process.env.ENCRYPTION_KEY = randomBytes(32).toString("hex");
process.env.MSH_PUBLISH = "false";
const actor = await db.user.create({
	data: {
		username: uid(),
		schoolId: uid(),
		role: "TEACHER",
		password: "disabled",
	},
});
const signal = AbortSignal.timeout(60000);
async function link(
	system: string,
	url: string,
	cookie: string,
	user: { id: string; role: string; school_id: string },
	externalId: string,
	assignments: string[] = [],
	students: object[] = [],
) {
	process.env[`${system}_BASE_URL`] = url;
	await db.identity.create({
		data: {
			owner: actor.id,
			schoolId: actor.schoolId,
			system,
			externalUserId: user.id,
			externalRole: user.role,
			credential: seal(cookie.split("=")[1], actor.id + system),
			externalScope: JSON.parse(
				JSON.stringify({
					school: user.school_id,
					classes: [
						{ id: "A", label: "校验班级", externalId, assignments, students },
					],
				}),
			),
		},
	});
}
const { createTestServer } = await import(
	pathToFileURL(join(m, "server/test-utils.mjs")).href
);
const mc = await createTestServer();
try {
	const { user, cookie } = await mc.login("teacher1");
	const classId = user.scopes.find(
		(x: { scope_type: string }) => x.scope_type === "CLASS",
	).scope_id;
	const sid = mc.db
		.prepare("SELECT id FROM students WHERE class_id=? LIMIT 1")
		.get(classId).id;
	await link(
		"MC",
		mc.baseUrl,
		cookie,
		user,
		classId,
		[],
		[{ id: "stu", externalId: sid }],
	);
	const api = await connect(actor, "MC", "A", signal);
	assert((await api.behavior()).data);
	assert((await api.behavior("stu")).data);
	console.log("MC overview and student OK");
} finally {
	await mc.close();
}
const dir = mkdtempSync(join(tmpdir(), "ct-msh-"));
mkdirSync(join(dir, "uploads"));
const sqlite = new DatabaseSync(join(dir, "smart-campus.sqlite"));
sqlite.exec(readFileSync(join(h, "server/schema.sql"), "utf8"));
const { seedTeachingFixture } = await import(
	pathToFileURL(join(h, "server/analysis.fixture.mjs")).href
);
const fixture = seedTeachingFixture(sqlite);
const weeks = [uid(), uid(), uid(), uid()];
const exercises = [
	["一元一次方程", "2x + 4 = 10", "3"],
	["因式分解", "分解 x² − 9", "(x + 3)(x − 3)"],
	["一次函数", "y = 2x + 1 在 x = 3 时的值", "7"],
];
const topics = exercises.map(([label]) => {
	const id = uid();
	sqlite
		.prepare("INSERT INTO knowledge VALUES(?,?,?,?,?,?,?,?)")
		.run(
			id,
			fixture.schoolId,
			"初中",
			"数学",
			label,
			"",
			fixture.teacherId,
			new Date().toISOString(),
		);
	return id;
});
function seedWeek(sql: DatabaseSync, week: number) {
	const time = new Date(Date.now() - (3 - week) * 7 * 86400000).toISOString();
	const id = weeks[week];
	sql
		.prepare(
			"INSERT INTO assignments(id,school_id,teacher_id,title,stage,subject,class_name,created_at) VALUES(?,?,?,?,?,?,?,?)",
		)
		.run(
			id,
			fixture.schoolId,
			fixture.teacherId,
			"数学周练" + (week + 1),
			"初中",
			"数学",
			"八年级（1）班",
			time,
		);
	const questions = exercises.map(([, prompt, answer], i) => {
		const q = uid();
		sql
			.prepare("INSERT INTO questions VALUES(?,?,?,?,?,?,?)")
			.run(q, id, i + 1, prompt, answer, topics[i], 1);
		return q;
	});
	for (const [i, student] of fixture.students.entries()) {
		const submission = uid();
		sql
			.prepare(
				"INSERT INTO submissions(id,assignment_id,student_id,student_name,file_path,file_type,status,teacher_reviewed,created_at) VALUES(?,?,?,?,'fixture.png','image/png','completed',1,?)",
			)
			.run(submission, id, student.id, student.name, time);
		for (const [j, q] of questions.entries()) {
			if (i === 1 && (j !== 0 || week === 3)) continue;
			sql
				.prepare(
					"INSERT INTO mistakes(id,submission_id,student_id,question_id,knowledge_id,reason,student_answer,correction,created_at) VALUES(?,?,?,?,?,?,?,?,?)",
				)
				.run(
					uid(),
					submission,
					student.id,
					q,
					topics[j],
					"计算错误",
					"0",
					exercises[j][2],
					time,
				);
		}
	}
}
for (let i = 0; i < 3; i++) seedWeek(sqlite, i);
sqlite.close();
const port = String(32000 + Math.floor(Math.random() * 5000)),
	url = `http://127.0.0.1:${port}`;
const child = spawn(process.execPath, ["server/index.mjs"], {
	cwd: h,
	windowsHide: true,
	stdio: "inherit",
	env: {
		PATH: process.env.PATH,
		SystemRoot: process.env.SystemRoot,
		HOST: "127.0.0.1",
		PORT: port,
		DATA_DIR: dir,
		APP_SECRET: randomBytes(32).toString("hex"),
		NODE_ENV: "test",
		SYSTEM_PRESSURE_ENABLED: "0",
	},
});
try {
	for (let i = 0; i < 60; i++) {
		await wait(250);
		assert(child.exitCode === null);
		if (
			await fetch(`${url}/api/health`)
				.then((r) => r.ok)
				.catch(() => false)
		)
			break;
	}
	const res = await fetch(`${url}/api/auth/login`, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ email: fixture.email, password: fixture.password }),
	});
	assert(res.ok);
	const cookie = res.headers.getSetCookie()[0].split(";")[0];
	await link(
		"MSH",
		url,
		cookie,
		{ id: fixture.teacherId, role: "teacher", school_id: fixture.schoolId },
		"test",
		[fixture.assignmentId, ...weeks],
		[{ id: "stu", externalId: fixture.students[0].id }],
	);
	const api = await connect(actor, "MSH", "A", signal);
	assert((await api.list()).items.length);
	assert((await api.homework(fixture.assignmentId)).questions.length);
	// Only the loopback child above can receive this write. Drive the actual
	// registry and approval service without substituting a model response.
	const session = await create(db, actor.id, "session", { title: "集成测试" });
	const task = await create(
		db,
		actor.id,
		"task",
		{ status: "running", seq: 0, artifacts: [], session_id: session.id },
		session.id,
	);
	const evidence = new EvidenceRegistry();
	const runTool = async (name: string, args: object) => {
		const action = await execute(
			actor,
			name,
			args,
			signal,
			uid(),
			"",
			evidence,
		);
		await db.$transaction(async (tx) =>
			action.commit(tx, await get(tx, actor.id, "task", task.id)),
		);
		return action.result as Record<string, unknown>;
	};
	const listMath = async () =>
		(await api.list()).items.filter((x) => x.subject === "数学");
	assert.equal((await listMath()).length, 3);
	const readStats = async (assignmentId: string) =>
		(await runTool("get_assignment_stats", { classId: "A", assignmentId }))
			.evidence_id;
	const ids = [];
	for (const id of weeks.slice(0, 3)) ids.push(await readStats(id));
	const imported = await runTool("refresh_space", { evidence_ids: ids });
	assert.equal(imported.added, 9);
	const again = await runTool("refresh_space", { evidence_ids: ids });
	assert.equal(again.added, 0);
	const spaceId = String(imported.space_id);
	const readSpace = () => locate(db, actor.id, "space", spaceId);
	async function confirmWeek(id: string) {
		const record = (await readSpace()).s.records.find((r) =>
			r.facts.some(
				(f) =>
					f.field_id === "topic" &&
					f.value === exercises[0][0] &&
					f.evidence[0].subject === id,
			),
		);
		assert(record);
		const [first, ...rest] = record.facts;
		await mutate(
			actor.id,
			"fact",
			first.id,
			{
				decision: "confirm",
				expected_revision: first.revision,
				related: rest.map((f) => ({ id: f.id, expected_revision: f.revision })),
			},
			async () => {},
		);
		return record.id;
	}
	const from_record = await confirmWeek(weeks[2]);
	const next = new DatabaseSync(join(dir, "smart-campus.sqlite"));
	seedWeek(next, 3);
	next.close();
	assert.equal((await listMath()).length, 4);
	const update = await runTool("refresh_space", {
		evidence_ids: [await readStats(weeks[3])],
	});
	assert.equal(update.space_id, spaceId);
	assert.equal(update.added, 3);
	const to_record = await confirmWeek(weeks[3]);
	const comparison = await runTool("compare_mastery", {
		space_id: spaceId,
		expected_revision: (await readSpace()).row.revision,
		from_record,
		to_record,
		inference: "本次样本较少",
		plan: "重练一元一次方程",
	});
	assert.equal((comparison.analysis as { change: number }).change, 0.5);
	console.log(
		"Math weeks 1–3: 9 records, replay: 0, week 4: +3, confirmed rate change: +0.5",
	);
	const target = { classId: "A", assignmentId: weeks[3] };
	const data = await api.homework(target.assignmentId);
	const numbers = data.questions.slice(0, 3).map((q) => q.number);
	const title = "集成测试重练";
	process.env.MSH_PUBLISH = "true";
	const published = async () => {
		const response = await fetch(url + "/api/teaching/assignments", {
			headers: { cookie },
		});
		assert(response.ok);
		return ((await response.json()) as { id: string; title: string }[]).filter(
			(x) => x.title === title,
		);
	};
	await runTool("create_practice_draft", { ...target, title, numbers });
	assert.equal((await published()).length, 0);
	const pending = await db.document.findFirstOrThrow({
		where: { owner: actor.id, parent: task.id, kind: "approval" },
	});
	const decision = {
		decision: "approve",
		operation_hash: (pending.body as { operation_hash: string }).operation_hash,
	};
	const result = await decide(actor, pending.id, decision);
	assert.equal(result.status, "executed");
	await decide(actor, pending.id, decision);
	const actual = await published();
	assert.equal(actual.length, 1);
	assert.equal(actual[0].id, (result.receipt as { id: string }).id);
	console.log(
		"Verified MSH receipt:",
		actual[0].id,
		"questions:",
		numbers.length,
	);
	process.env.MSH_PUBLISH = "false";
	const submission = await api.upload(fixture.assignmentId, "stu", [
		{
			bytes: Buffer.from(
				"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
				"base64",
			),
			type: "image/png",
			ext: "png",
		},
	]);
	assert(submission);
	console.log("MSH list, reviewed statistics and isolated upload OK");
} finally {
	child.kill();
	await db.$disconnect();
}
