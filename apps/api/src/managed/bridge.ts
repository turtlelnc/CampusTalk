import { randomBytes, timingSafeEqual } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { Express, Response } from "express";

type Context = {
	db: DatabaseSync;
	setSession: (res: Response, id: string) => void;
};
type Actor = {
	id: string;
	schoolId: string;
	username: string;
	role: string;
	schoolName?: string;
	name?: string;
};

// Runs inside each dedicated workbench, with its own native session issuer.
export function mountCampus(app: Express, { db, setSession }: Context) {
	const { CT_SYSTEM, CT_KEY, CT_SCHOOL_ID, CT_API, CT_ORIGIN } = process.env;
	if (
		!CT_KEY ||
		CT_KEY.length < 32 ||
		!CT_API ||
		!CT_SCHOOL_ID ||
		!CT_ORIGIN ||
		!["MSH", "MC"].includes(CT_SYSTEM ?? "")
	)
		throw Error("Missing integration configuration");
	const parents =
		new URL(CT_ORIGIN).origin +
		(process.env.CT_PUBLIC_ORIGIN === "https://campustalk.cc.cd"
			? " https://campustalk.cc.cd"
			: "");
	const msh = CT_SYSTEM === "MSH";
	const cookie = msh ? "sc_session" : "mse_session";
	function trusted(value = "") {
		const key = Buffer.from(CT_KEY as string),
			received = Buffer.from(value);
		return key.length === received.length && timingSafeEqual(key, received);
	}
	function authorize(a: Actor, create = false) {
		if (
			!a ||
			!["SCHOOL_ADMIN", "TEACHER"].includes(a.role) ||
			!/^[\w-]{1,100}$/.test(a.schoolId) ||
			!/^[\w-]{1,100}$/.test(a.username) ||
			!/^[\w-]{1,100}$/.test(a.id) ||
			(a.schoolName !== undefined &&
				(typeof a.schoolName !== "string" ||
					a.schoolName.trim().length < 1 ||
					a.schoolName.length > 120)) ||
			(create && a.schoolName === undefined) ||
			(a.name !== undefined &&
				(typeof a.name !== "string" || a.name.length > 120))
		)
			throw Error("Identity mismatch");
		const admin = a.role === "SCHOOL_ADMIN",
			role = msh ? "teacher" : admin ? "SYSTEM_ADMIN" : "DUTY_TEACHER";
		const now = new Date().toISOString();
		const lookup = db.prepare("SELECT * FROM users WHERE id=?");
		if (create && !lookup.get(a.id)) {
			db.exec("BEGIN IMMEDIATE");
			try {
				const salt = randomBytes(16).toString("hex"),
					hash = randomBytes(64).toString("hex");
				const name = a.name || a.username;
				const schoolName = a.schoolName ?? a.username;
				if (msh) {
					db.prepare(
						"INSERT OR IGNORE INTO schools(id,name,created_at) VALUES(?,?,?)",
					).run(a.schoolId, schoolName, now);
					db.prepare(
						"INSERT INTO users(id,school_id,role,name,username,password_hash,salt,created_at,is_school_admin) VALUES(?,?,?,?,?,?,?,?,?)",
					).run(
						a.id,
						a.schoolId,
						role,
						name,
						a.username,
						hash,
						salt,
						now,
						Number(admin),
					);
				} else {
					db.prepare(
						"INSERT OR IGNORE INTO schools(id,name,code,created_at) VALUES(?,?,?,?)",
					).run(a.schoolId, schoolName, a.schoolId, now);
					db.prepare(
						"INSERT INTO users(id,school_id,account,display_name,role,password_hash,salt,created_at) VALUES(?,?,?,?,?,?,?,?)",
					).run(a.id, a.schoolId, a.username, name, role, hash, salt, now);
				}
				db.exec("COMMIT");
			} catch (e) {
				db.exec("ROLLBACK");
				throw e;
			}
		}
		const user = lookup.get(a.id);
		if (
			!user ||
			user.school_id !== a.schoolId ||
			user.role !== role ||
			(msh
				? user.username !== a.username || user.is_school_admin !== Number(admin)
				: user.account !== a.username || user.status !== "ACTIVE")
		)
			throw Error("Binding conflict");
		return role;
	}
	function session(id: string) {
		return db
			.prepare(
				"SELECT id FROM sessions WHERE user_id=? AND expires_at>? ORDER BY expires_at DESC LIMIT 1",
			)
			.get(id, new Date(Date.now() + 60000).toISOString())?.id;
	}
	app.post("/api/campus/provision", (req, res) => {
		if (!trusted(req.get("X-Campus-Key"))) return res.sendStatus(403);
		try {
			const role = authorize(req.body, true),
				id = req.body.id;
			if (!session(id)) setSession(res, id);
			res.removeHeader("Set-Cookie");
			return res
				.set("Cache-Control", "no-store")
				.json({ id, role, token: session(id) });
		} catch {
			return res.sendStatus(409);
		}
	});
	app.use((req, res, next) => {
		res.set("Cache-Control", "no-store");
		if (!msh && !req.path.startsWith("/api/")) {
			// The dedicated HTML shell permits exactly the configured parent.
			res.removeHeader("X-Frame-Options");
			res.set(
				"Content-Security-Policy",
				String(res.get("Content-Security-Policy")).replace(
					"frame-ancestors 'none'",
					"frame-ancestors " + parents,
				),
			);
		}
		if (msh) res.set("Content-Security-Policy", "frame-ancestors " + parents);
		next();
	});
	app.use("/api", async (req, res, next) => {
		if (/^\/(auth\/|schools\/register)/i.test(req.path))
			return res
				.status(403)
				.json({ error: "请在 CampusTalk 中管理账号和登录状态" });
		if (trusted(req.get("X-Campus-Key"))) return next();
		const token = req.headers.cookie?.match(
			/(?:^|;\s*)ct=([a-f0-9]{64})(?:;|$)/,
		)?.[1];
		req.headers.cookie = "";
		if (!token) return res.sendStatus(401);
		try {
			const auth = await fetch(CT_API + "/api/v1/auth/me", {
				headers: { cookie: "ct=" + token },
				redirect: "error",
				signal: AbortSignal.timeout(3500),
			});
			if (!auth.ok) return res.sendStatus(auth.status === 401 ? 401 : 503);
			const { data } = (await auth.json()) as { data: Actor };
			authorize(data);
			// MC backup jobs are database-wide. Other schools keep their own scoped admin features.
			if (
				!msh &&
				data.role === "SCHOOL_ADMIN" &&
				data.schoolId !== CT_SCHOOL_ID &&
				/^\/admin\/backups(?:\/|$)/i.test(req.path)
			)
				return res.sendStatus(403);
			const sid = session(data.id);
			if (!sid) return res.sendStatus(401);
			req.headers.cookie = cookie + "=" + sid;
			return next();
		} catch {
			return res.sendStatus(403);
		}
	});
}
