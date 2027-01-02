import { randomBytes } from "node:crypto";
import { Prisma, type User } from "@prisma/client";
import * as c from "../../../../packages/contracts/src/learning.js";
import { audit, check, db, digest, password, type Tx } from "../core.js";
import { membership, isTeacherRole, writeClass } from "../relay/access.js";
import { listClasses } from "../relay/classes.js";

export const staff = (u: User) =>
	u.role === "TEACHER" || u.role === "SCHOOL_ADMIN";
export async function teacher(tx: Tx, u: User, classId: string) {
	check(
		staff(u) && isTeacherRole((await membership(u, classId, tx)).role),
		403,
	);
}
async function schoolOwner(tx: Tx, u: User) {
	return (
		u.role === "SCHOOL_ADMIN" &&
		!!(await tx.school.findFirst({ where: { id: u.schoolId, adminId: u.id } }))
	);
}

export async function newAccount(u: User, raw: unknown) {
	check(await schoolOwner(db, u), 403);
	const input = c.accountInput.parse(raw);
	const encoded = await password(input.password);
	return db.$transaction(async (tx) => {
		check(await schoolOwner(tx, u), 403);
		const account = await tx.user.create({
			data: {
				schoolId: u.schoolId,
				username: input.username,
				password: encoded,
				role: input.role,
			},
			select: { id: true },
		});
		await audit(tx, u.id, account.id, "learning.account.created", {
			role: input.role,
		});
		return account;
	});
}

function current(schoolId: string) {
	return {
		active: true,
		user: { role: "STUDENT", active: true, schoolId },
		class: { schoolId },
		OR: [{ untilAt: null }, { untilAt: { gt: new Date() } }],
	};
}
export async function roster(tx: Tx, schoolId: string, classId: string) {
	const rows = await tx.classMember.findMany({
		where: { ...current(schoolId), classId },
		select: { userId: true, label: true, user: { select: { username: true } } },
		orderBy: { userId: "asc" },
	});
	return rows.map((m) => ({ id: m.userId, name: m.label || m.user.username }));
}

export async function linksFor(tx: Tx, u: User, classId?: string) {
	const parent = u.role === "PARENT";
	if (!parent) {
		check(classId, 403);
		await teacher(tx, u, classId);
	}
	const rows = await tx.familyLink.findMany({
		where: {
			room: { schoolId: u.schoolId },
			classId,
			...(parent
				? { parentId: u.id, state: "active" }
				: { state: { in: ["invited", "active"] } }),
		},
		include: { room: { select: { name: true } } },
		orderBy: { updatedAt: "desc" },
	});
	if (!rows.length) return [];
	const [members, parents] = await Promise.all([
		tx.classMember.findMany({
			where: {
				...current(u.schoolId),
				classId: { in: rows.map((x) => x.classId) },
				userId: { in: rows.map((x) => x.studentId) },
			},
			select: {
				userId: true,
				label: true,
				classId: true,
				user: { select: { username: true } },
			},
		}),
		parent
			? []
			: tx.user.findMany({
					where: {
						schoolId: u.schoolId,
						id: { in: rows.map((x) => x.parentId) },
						role: "PARENT",
						active: true,
					},
					select: { id: true, username: true },
				}),
	]);
	const names = new Map(parents.map((x) => [x.id, x.username]));
	const children = new Map(
		members.map((m) => [
			m.classId + "/" + m.userId,
			m.label || m.user.username,
		]),
	);
	return rows.flatMap((x) => {
		const studentName = children.get(x.classId + "/" + x.studentId);
		if (!studentName && parent) return [];
		return [
			c.familyLink.parse({
				id: x.id,
				classId: x.classId,
				className: x.room.name,
				studentId: x.studentId,
				studentName: studentName ?? x.studentId,
				parentName: names.get(x.parentId),
				revision: x.revision,
				state:
					x.state === "invited" && x.expiresAt <= new Date()
						? "expired"
						: x.state,
			}),
		];
	});
}

export async function home(u: User) {
	if (u.role === "PARENT")
		return { links: await linksFor(db, u), canProvision: false, classes: [] };
	check(staff(u) || u.role === "STUDENT", 403);
	const classes = (await listClasses(u))
		.filter((x) => u.role === "STUDENT" || isTeacherRole(x.myRole))
		.map(({ id, name }) => ({ id, name }));
	if (u.role !== "STUDENT" || !classes.length)
		return { links: [], classes, canProvision: await schoolOwner(db, u) };

	const counts = await db.$queryRaw<{ classId: string; unread: bigint }[]>`
		SELECT publication.classId, COUNT(*) AS unread
		FROM LearningRecipient AS recipient
		JOIN LearningEvent AS publication ON publication.id = recipient.eventId
		WHERE recipient.studentId = ${u.id} AND recipient.readAt IS NULL
			AND publication.state = 'published' AND publication.classId IN (${Prisma.join(classes.map(({ id }) => id))})
		GROUP BY publication.classId
	`;
	const unreadByClass = new Map(
		counts.map(({ classId, unread }) => [classId, Number(unread)]),
	);
	return {
		links: [],
		classes: classes.map((entry) => ({
			...entry,
			unread: unreadByClass.get(entry.id) ?? 0,
		})),
		canProvision: false,
	};
}

export async function invite(u: User, classId: string, raw: unknown) {
	const input = c.inviteInput.parse(raw);
	return writeClass(u, classId, async (tx, actor) => {
		check(staff(u) && isTeacherRole(actor.role), 403);
		const student = await tx.classMember.findFirst({
			where: { ...current(u.schoolId), classId, userId: input.studentId },
		});
		const parent = await tx.user.findFirst({
			where: {
				schoolId: u.schoolId,
				role: "PARENT",
				active: true,
				username: input.parentUsername,
			},
		});
		check(
			student?.userId === input.studentId &&
				parent?.username === input.parentUsername,
			422,
			"INVALID_RECIPIENT",
		);
		const key = { classId, studentId: student.userId, parentId: parent.id };
		const existing = await tx.familyLink.findUnique({
			where: { classId_parentId_studentId: key },
		});
		check(existing?.state !== "active", 409, "ALREADY_BOUND");
		const code = randomBytes(16).toString("hex");
		const data = {
			issuerId: u.id,
			state: "invited",
			expiresAt: new Date(Date.now() + 30 * 60_000),
			tokenHash: digest("family/" + code),
		};
		const link = await tx.familyLink.upsert({
			where: { classId_parentId_studentId: key },
			create: { ...key, ...data },
			update: { ...data, revision: { increment: 1 } },
		});
		await audit(tx, u.id, link.id, "family.invited", {
			...key,
			revision: link.revision,
			verified: input.verified,
		});
		return { code, id: link.id, expiresAt: link.expiresAt.toISOString() };
	});
}

// Serialize claims and revocations with roster edits and class publications.
async function familyWrite<T>(
	u: User,
	classId: string,
	fn: (tx: Tx) => Promise<T>,
) {
	return db.$transaction(async (tx) => {
		await tx.$queryRaw`SELECT id FROM ClassRoom WHERE id=${classId} AND schoolId=${u.schoolId} FOR UPDATE`;
		check(
			await tx.user.findFirst({
				where: { id: u.id, active: true, role: u.role, schoolId: u.schoolId },
			}),
			403,
		);
		return fn(tx);
	});
}
export async function accept(u: User, raw: unknown) {
	check(u.role === "PARENT", 403);
	const tokenHash = digest("family/" + c.acceptInput.parse(raw).code);
	const key = {
		parentId: u.id,
		tokenHash,
		state: "invited",
		room: { schoolId: u.schoolId },
	};
	const found = await db.familyLink.findFirst({
		where: key,
		select: { classId: true },
	});
	check(found, 403, "INVALID_INVITE");
	return familyWrite(u, found.classId, async (tx) => {
		const link = await tx.familyLink.findFirst({
			where: { ...key, classId: found.classId, expiresAt: { gt: new Date() } },
		});
		check(link, 403, "INVALID_INVITE");
		const issuer = await tx.user.findFirst({
			where: { id: link.issuerId, schoolId: u.schoolId, active: true },
		});
		check(issuer, 403);
		await teacher(tx, issuer, link.classId);
		check(
			await tx.classMember.findFirst({
				where: {
					...current(u.schoolId),
					classId: link.classId,
					userId: link.studentId,
				},
			}),
			403,
		);
		const result = await tx.familyLink.update({
			where: { id: link.id, revision: link.revision },
			data: { state: "active", tokenHash: null, revision: { increment: 1 } },
			select: { id: true, revision: true },
		});
		await audit(tx, u.id, result.id, "family.accepted", {
			revision: result.revision,
		});
		return result;
	});
}
export async function revoke(u: User, id: string, raw: unknown) {
	const { expected_revision } = c.revokeInput.parse(raw);
	const found = await db.familyLink.findFirst({
		where: { id, room: { schoolId: u.schoolId } },
		select: { id: true, classId: true },
	});
	check(found?.id === id, 403);
	return familyWrite(u, found.classId, async (tx) => {
		const link = await tx.familyLink.findUnique({ where: { id } });
		check(link, 403);
		if (u.role === "PARENT") check(link.parentId === u.id, 403);
		else await teacher(tx, u, link.classId);
		check(link.revision === expected_revision && link.state !== "revoked", 409);
		const result = await tx.familyLink.update({
			where: { id },
			data: { state: "revoked", tokenHash: null, revision: { increment: 1 } },
			select: { id: true, revision: true },
		});
		await audit(tx, u.id, id, "family.revoked", { revision: result.revision });
		return result;
	});
}

export async function audience(
	tx: Tx,
	u: User,
	classId: string,
	childId?: string,
) {
	// A running model tool may still hold the user snapshot from task start.
	check(
		await tx.user.findFirst({
			where: { id: u.id, active: true, role: u.role, schoolId: u.schoolId },
			select: { id: true },
		}),
		403,
	);
	if (staff(u)) {
		check(!childId, 403);
		await teacher(tx, u, classId);
		return undefined;
	}
	if (u.role === "STUDENT") {
		check(!childId, 403);
		await membership(u, classId, tx);
		return u.id;
	}
	check(u.role === "PARENT" && childId, 403);
	const link = await tx.familyLink.findFirst({
		where: {
			parentId: u.id,
			studentId: childId,
			classId,
			state: "active",
			room: { schoolId: u.schoolId },
		},
	});
	check(link?.studentId === childId && link.classId === classId, 403);
	check(
		await tx.classMember.findFirst({
			where: { ...current(u.schoolId), userId: childId, classId },
		}),
		403,
	);
	return childId;
}
