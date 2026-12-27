import { randomBytes } from "node:crypto";
import type { User } from "@prisma/client";
import { audit, check, db, digest, password, uid } from "./core.js";
import { register, binding } from "./shared.js";

export async function createAccount(body: unknown, actor?: User) {
	const input = register.parse(body);
	const id = uid();
	const schoolId =
		input.kind === "school" ? uid() : (actor?.schoolId ?? `pending:${id}`);
	const hashed = await password(input.password);
	return db.$transaction(async (tx) => {
		const user = await tx.user.create({
			data: {
				id,
				username: input.username,
				password: hashed,
				schoolId,
				role: input.kind === "school" ? "SCHOOL_ADMIN" : "TEACHER",
			},
		});
		if (input.kind === "school")
			await tx.school.create({
				data: { id: schoolId, adminId: id, name: input.schoolName },
			});
		await audit(tx, actor?.id ?? id, id, "account.registered", {
			kind: input.kind,
		});
		return user;
	});
}

export async function membership(
	user: User,
	reportInvite?: (expiry: string) => void,
) {
	const school = await db.school.findUnique({ where: { id: user.schoolId } });
	if (user.role === "SCHOOL_ADMIN" && school?.adminId === user.id)
		reportInvite?.(
			school.inviteHash && school.expiresAt && school.expiresAt > new Date()
				? school.expiresAt.toISOString()
				: "inactive",
		);
	// Provisioned accounts may already have a school identifier and live credentials.
	const canBind =
		user.role === "TEACHER" &&
		!school &&
		!(await db.identity.count({ where: { owner: user.id } }));
	return {
		name: school?.name ?? null,
		admin: user.role === "SCHOOL_ADMIN" && school?.adminId === user.id,
		canBind,
	};
}

export async function invite(user: User) {
	check(user.role === "SCHOOL_ADMIN", 403);
	const code = randomBytes(8).toString("hex").toUpperCase();
	const expiresAt = new Date(Date.now() + 86400000);
	await db.$transaction(async (tx) => {
		const changed = await tx.school.updateMany({
			where: { id: user.schoolId, adminId: user.id },
			data: { inviteHash: digest(code), expiresAt },
		});
		check(changed.count === 1, 403);
		await audit(tx, user.id, user.schoolId, "school.invited");
	});
	return { code, expiresAt };
}

export async function bind(user: User, body: unknown) {
	const { code } = binding.parse(body);
	check((await membership(user)).canBind, 403);
	const inviteHash = digest(code);
	return db.$transaction(async (tx) => {
		const school = await tx.school.findUnique({ where: { inviteHash } });
		check(school, 422, "INVALID_INVITE");
		const claim = await tx.school.updateMany({
			where: { id: school.id, inviteHash, expiresAt: { gt: new Date() } },
			data: { inviteHash: null, expiresAt: null },
		});
		check(claim.count === 1, 422, "INVALID_INVITE");
		const updated = await tx.user.updateMany({
			where: {
				id: user.id,
				active: true,
				role: "TEACHER",
				schoolId: user.schoolId,
				links: { none: {} },
			},
			data: { schoolId: school.id },
		});
		check(updated.count === 1, 409);
		await audit(tx, user.id, school.id, "school.bound");
		return { name: school.name };
	});
}
