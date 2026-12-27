import { z } from "zod";
import type { User } from "@prisma/client";
import { audit, db, check, Failure, seal } from "./core.js";
import { endpoint } from "./provider.js";
import { id } from "./shared.js";

const systems = z.enum(["MSH", "MC"]);
export async function launch(user: User, system: string) {
	systems.parse(system);
	check(
		user.active && ["SCHOOL_ADMIN", "TEACHER"].includes(user.role),
		403,
		"SCHOOL_NOT_LINKED",
	);
	const school = await db.school.findUnique({ where: { id: user.schoolId } });
	check(
		school && (user.role === "SCHOOL_ADMIN") === (school.adminId === user.id),
		403,
		"SCHOOL_NOT_LINKED",
	);
	const key = process.env[system + "_BRIDGE_KEY"],
		base = process.env[system + "_BASE_URL"];
	check(key && key.length >= 32 && base, 503);
	const url = endpoint(base),
		origin = new URL(process.env.FRONTEND_ORIGIN as string);
	check(
		new URL(url).hostname === origin.hostname &&
			new URL(url).protocol === origin.protocol &&
			new URL(url).origin === url &&
			url !== origin.origin,
		503,
	);
	const owner = user.id,
		schoolId = school.id;
	const where = { owner_system: { owner, system } };
	const link = await db.identity.findUnique({ where });
	check(
		!link || (link.schoolId === schoolId && link.externalUserId === owner),
		409,
	);
	const profile = await db.document.findFirst({
		where: { owner, kind: "teacherProfile" },
	});
	const name = (profile?.body as { name?: string } | undefined)?.name;
	const response = await fetch(url + "/api/campus/provision", {
		method: "POST",
		headers: { "Content-Type": "application/json", "X-Campus-Key": key },
		redirect: "error",
		signal: AbortSignal.timeout(4000),
		body: JSON.stringify({
			id: owner,
			username: user.username,
			name,
			schoolId,
			schoolName: school.name,
			role: user.role,
		}),
	}).catch(() => {
		throw new Failure(503, "WORKBENCH_OFFLINE");
	});
	check(response.ok, response.status === 409 ? 409 : 502, "WORKBENCH_REJECTED");
	const result = z
		.object({ id, role: id, token: z.string().regex(/^[a-f0-9]{64}$/) })
		.parse(await response.json());
	check(
		result.id === owner &&
			result.role ===
				(system === "MSH"
					? "teacher"
					: user.role === "TEACHER"
						? "DUTY_TEACHER"
						: "SYSTEM_ADMIN"),
		403,
	);
	const credential = seal(result.token, owner + system);
	await db.$transaction(async (tx) => {
		if (link) {
			const changed = await tx.identity.updateMany({
				where: {
					owner,
					system,
					schoolId,
					externalUserId: owner,
					externalRole: result.role,
				},
				data: { credential },
			});
			check(changed.count === 1);
		} else {
			await tx.identity.create({
				data: {
					owner,
					schoolId,
					system,
					externalUserId: owner,
					externalRole: result.role,
					externalScope: { school: schoolId, classes: [] },
					credential,
				},
			});
			await audit(tx, owner, system, "workbench.bound");
		}
	});
	return { url };
}
export async function enroll(user: User) {
	const results = await Promise.allSettled(
		systems.options.map((s) => launch(user, s)),
	);
	return systems.options.filter((_, i) => results[i].status === "rejected");
}
export async function reconcile() {
	const schools = await db.school.findMany({ select: { id: true } });
	if (!schools.length) return;
	const users = await db.user.findMany({
		where: {
			active: true,
			schoolId: { in: schools.map((school) => school.id) },
			role: { in: ["TEACHER", "SCHOOL_ADMIN"] },
		},
		orderBy: { role: "asc" },
	});
	for (const user of users) {
		const pending = await enroll(user);
		if (pending.length)
			console.warn("Pending workbench enrollment", pending.join(","));
	}
}
