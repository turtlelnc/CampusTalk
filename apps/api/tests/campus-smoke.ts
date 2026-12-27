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
import { db, uid, seal } from "../src/core.js";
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
		[fixture.assignmentId],
		[{ id: "stu", externalId: fixture.students[0].id }],
	);
	const api = await connect(actor, "MSH", "A", signal);
	assert((await api.list()).items.length);
	assert((await api.homework(fixture.assignmentId)).questions.length);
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
