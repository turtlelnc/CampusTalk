import { existsSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { z } from "zod";

// Local Playwright fixture. Never listen on a public interface or clear shared data.
if (existsSync(".env.test.local")) process.loadEnvFile(".env.test.local");
const dbUrl = new URL(process.env.DATABASE_URL ?? "");
if (
	process.env.NODE_ENV === "production" ||
	dbUrl.protocol !== "mysql:" ||
	dbUrl.pathname !== "/campustalk_test" ||
	!["127.0.0.1", "localhost"].includes(dbUrl.hostname) ||
	[...dbUrl.searchParams.keys()].some(
		(k) => !["connection_limit", "pool_timeout", "connect_timeout"].includes(k),
	)
)
	throw new Error("Expected the isolated loopback campustalk_test database");
const { CT_RUN, CT_PASSWORD } = z
	.object({
		CT_RUN: z.string().regex(/^[a-f0-9]{12}$/),
		CT_PASSWORD: z.string().regex(/^[a-f0-9]{48}$/),
	})
	.parse(process.env);
Object.assign(process.env, {
	NODE_ENV: "test",
	APP_SECRET: randomBytes(32).toString("hex"),
	ENCRYPTION_KEY: randomBytes(32).toString("hex"),
	FRONTEND_ORIGIN: "http://127.0.0.1:5282",
});
const { app } = await import("../src/app.js");
const { db, uid, password } = await import("../src/core.js");
const schoolId = uid();
const hash = await password(CT_PASSWORD);
await db.user.createMany({
	data: ["teacher", "student", "reviewer", "peer", "tutor", "monitor", "parent"].map((name) => ({
		username: name + "_" + CT_RUN,
		role: name === "parent" ? "PARENT" : ["teacher", "reviewer", "tutor"].includes(name) ? "TEACHER" : "STUDENT",
		password: hash,
		schoolId,
	})),
});
const server = app().listen(3282, "127.0.0.1");
function stop() {
	server.close(() => {
		void db.$disconnect();
	});
	server.closeAllConnections();
}
process.once("SIGTERM", stop);
process.once("SIGINT", stop);
