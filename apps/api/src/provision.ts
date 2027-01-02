import { z } from "zod";
import { db, secrets, password, seal, json, check, audit } from "./core.js";
import { id } from "./shared.js";
import { scope } from "./campus.js";
secrets();
const username = id.parse(process.env.CT_USERNAME);
const system = process.env.CT_SYSTEM;
if (!system) {
	const role = z
		.enum(["TEACHER", "STUDENT", "PARENT", "SCHOOL_ADMIN", "SYSTEM_ADMIN"])
		.parse(process.env.CT_ROLE);
	const schoolId = id.parse(process.env.CT_SCHOOL);
	await db.user.create({
		data: {
			username,
			schoolId,
			role,
			password: await password(
				z.string().min(12).max(256).parse(process.env.CT_PASSWORD),
			),
		},
	});
} else {
	z.enum(["MSH", "MC"]).parse(system);
	const user = await db.user.findUniqueOrThrow({ where: { username } });
	check(user.role !== "PARENT", 403);
	const externalUserId = id.parse(process.env.CT_EXTERNAL_ID),
		externalRole = id.parse(process.env.CT_EXTERNAL_ROLE);
	const map = scope.parse(JSON.parse(process.env.CT_SCOPE ?? ""));
	check(new Set(map.classes.map((x) => x.id)).size === map.classes.length, 422);
	const assignments = map.classes.flatMap((g) => g.assignments);
	check(new Set(assignments).size === assignments.length, 422);
	const token = z
		.string()
		.regex(/^[A-Za-z0-9._~-]+$/)
		.parse(process.env.CT_SESSION);
	const data = {
		owner: user.id,
		system,
		schoolId: user.schoolId,
		externalUserId,
		externalRole,
		credential: seal(token, user.id + system),
		externalScope: json(map),
	};
	await db.$transaction(async (tx) => {
		await tx.identity.upsert({
			where: { owner_system: { owner: user.id, system } },
			create: data,
			update: data,
		});
		await audit(tx, user.id, system, "identity.provisioned", {
			externalUserId,
			externalRole,
		});
	});
}
await db.$disconnect();
