import { randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";
import { once } from "node:events";
import { DatabaseSync } from "node:sqlite";
import express from "express";
import { parse } from "cookie";
import request from "supertest";
import { afterEach, test, expect } from "vitest";
import { mountCampus } from "../src/managed/bridge.js";

const rootSchool = "root-school";
const newSchool = "new-school";
const key = randomBytes(32).toString("hex");
let server: Server | undefined;
let database: DatabaseSync | undefined;

afterEach(async () => {
	server?.closeAllConnections();
	server?.close();
	server = undefined;
	database?.close();
	database = undefined;
});

async function setup(system: "MSH" | "MC") {
	const actors = new Map<string, object>();
	server = createServer((req, res) => {
		const token = parse(req.headers.cookie ?? "").ct ?? "";
		const actor = actors.get(token);
		res.statusCode = actor ? 200 : 401;
		res.setHeader("Content-Type", "application/json");
		res.end(JSON.stringify(actor ? { data: actor } : {}));
	});
	server.listen(0, "127.0.0.1");
	await once(server, "listening");
	const address = server.address();
	if (!address || typeof address === "string") throw Error("No address");
	Object.assign(process.env, {
		CT_SYSTEM: system,
		CT_KEY: key,
		CT_SCHOOL_ID: rootSchool,
		CT_API: "http://127.0.0.1:" + address.port,
		CT_ORIGIN: "http://127.0.0.1:5183",
		CT_PUBLIC_ORIGIN: "https://campustalk.cc.cd",
	});
	const db = new DatabaseSync(":memory:");
	database = db;
	if (system === "MSH") {
		db.exec(
			"CREATE TABLE schools(id TEXT PRIMARY KEY,name TEXT NOT NULL,created_at TEXT NOT NULL); CREATE TABLE users(id TEXT PRIMARY KEY,school_id TEXT NOT NULL,role TEXT NOT NULL,name TEXT NOT NULL,username TEXT UNIQUE,password_hash TEXT NOT NULL,salt TEXT NOT NULL,created_at TEXT NOT NULL,is_school_admin INTEGER NOT NULL DEFAULT 0); CREATE TABLE sessions(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,expires_at TEXT NOT NULL)",
		);
	} else {
		db.exec(
			"CREATE TABLE schools(id TEXT PRIMARY KEY,name TEXT NOT NULL,code TEXT NOT NULL UNIQUE,created_at TEXT NOT NULL); CREATE TABLE users(id TEXT PRIMARY KEY,school_id TEXT NOT NULL,account TEXT NOT NULL UNIQUE,display_name TEXT NOT NULL,role TEXT NOT NULL,password_hash TEXT NOT NULL,salt TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'ACTIVE',created_at TEXT NOT NULL); CREATE TABLE sessions(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,expires_at TEXT NOT NULL)",
		);
	}
	let sequence = 0;
	const app = express();
	app.use(express.json());
	mountCampus(app, {
		db,
		setSession: (_res, userId) => {
			db.prepare(
				"INSERT INTO sessions(id,user_id,expires_at) VALUES(?,?,?)",
			).run(
				"session-" + ++sequence,
				userId,
				new Date(Date.now() + 3600000).toISOString(),
			);
		},
	});
	app.get("/api/me", (req, res) => {
		res.json({ cookie: req.headers.cookie });
	});
	app.all("/api/admin/backups", (_req, res) => {
		res.json({ global: true });
	});
	return { app, db, actors };
}

function actor(id: string, schoolId: string, role: "SCHOOL_ADMIN" | "TEACHER") {
	return {
		id,
		schoolId,
		role,
		username: id,
		schoolName: schoolId,
		name: id,
	};
}

test("MSH provisions independent schools and maps native sessions", async () => {
	const { app, db, actors } = await setup("MSH");
	const admin = actor("admin-new", newSchool, "SCHOOL_ADMIN");
	const teacher = actor("teacher-new", newSchool, "TEACHER");
	const root = actor("admin-root", rootSchool, "SCHOOL_ADMIN");
	for (const member of [admin, teacher, root]) {
		const created = await request(app)
			.post("/api/campus/provision")
			.set("X-Campus-Key", key)
			.send(member)
			.expect(200);
		expect(created.body).toMatchObject({ id: member.id, role: "teacher" });
		expect(created.body.token).toMatch(/^session-/);
	}
	expect(db.prepare("SELECT * FROM schools ORDER BY id").all()).toHaveLength(2);
	expect(
		db
			.prepare("SELECT school_id,is_school_admin FROM users WHERE id=?")
			.get(admin.id),
	).toEqual({ school_id: newSchool, is_school_admin: 1 });
	expect(
		db
			.prepare("SELECT school_id,is_school_admin FROM users WHERE id=?")
			.get(teacher.id),
	).toEqual({ school_id: newSchool, is_school_admin: 0 });
	await request(app)
		.post("/api/campus/provision")
		.set("X-Campus-Key", key)
		.send({ ...teacher, schoolId: "other-school" })
		.expect(409);
	const adminToken = "a".repeat(64),
		teacherToken = "b".repeat(64);
	actors.set(adminToken, { ...admin, schoolName: undefined });
	actors.set(teacherToken, { ...teacher, schoolName: undefined });
	expect(
		(
			await request(app)
				.get("/api/me")
				.set("Cookie", "ct=" + adminToken)
				.expect(200)
		).body.cookie,
	).toMatch(/^sc_session=session-/);
	await request(app)
		.get("/api/me")
		.set("Cookie", "ct=" + teacherToken)
		.expect(200);
	await request(app)
		.get("/api/me")
		.set("Cookie", "ct=" + "f".repeat(64))
		.expect(401);
});

test("MC provides school-scoped admins and blocks global backup controls", async () => {
	const { app, db, actors } = await setup("MC");
	const root = actor("admin-root", rootSchool, "SCHOOL_ADMIN");
	const admin = actor("admin-new", newSchool, "SCHOOL_ADMIN");
	const teacher = actor("teacher-new", newSchool, "TEACHER");
	for (const member of [root, admin, teacher]) {
		const created = await request(app)
			.post("/api/campus/provision")
			.set("X-Campus-Key", key)
			.send(member)
			.expect(200);
		expect(created.body.id).toBe(member.id);
		expect(created.body.role).toBe(
			member.role === "TEACHER" ? "DUTY_TEACHER" : "SYSTEM_ADMIN",
		);
	}
	expect(db.prepare("SELECT id,code FROM schools ORDER BY id").all()).toEqual([
		{ id: newSchool, code: newSchool },
		{ id: rootSchool, code: rootSchool },
	]);
	const rootToken = "a".repeat(64),
		adminToken = "b".repeat(64),
		teacherToken = "c".repeat(64);
	actors.set(rootToken, { ...root, schoolName: undefined });
	actors.set(adminToken, { ...admin, schoolName: undefined });
	actors.set(teacherToken, { ...teacher, schoolName: undefined });
	await request(app)
		.get("/api/admin/backups")
		.set("Cookie", "ct=" + adminToken)
		.expect(403);
	await request(app)
		.get("/api/admin/backups")
		.set("Cookie", "ct=" + rootToken)
		.expect(200);
	expect(
		(
			await request(app)
				.get("/api/me")
				.set("Cookie", "ct=" + teacherToken)
				.expect(200)
		).body.cookie,
	).toMatch(/^mse_session=session-/);
});
