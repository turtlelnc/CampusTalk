import { type User } from "@prisma/client";
import { db, check, audit } from "../core.js";
import { revokeFamilyLinks } from "../learning/revoke.js";
import { isTeacherRole, membership, effectiveRole, writeClass, type RelayRole } from "./access.js";
import * as c from "./contracts.js";

export async function listClasses(user: User) {
	const now = new Date();
	const rows = await db.classMember.findMany({
		where: {
			userId: user.id,
			active: true,
			OR: [{ untilAt: null }, { untilAt: { gt: now } }],
		},
		include: { class: true },
		orderBy: { joinedAt: "asc" },
	});
	const result: {
		id: string;
		name: string;
		grade: string | null;
		timezone: string;
		myRole: RelayRole;
	}[] = [];
	const seen = new Set<string>();
	for (const r of rows) {
		if (r.class.schoolId !== user.schoolId || seen.has(r.class.id)) continue;
		seen.add(r.class.id);
		result.push({
			id: r.class.id,
			name: r.class.name,
			grade: r.class.grade,
			timezone: r.class.timezone,
			myRole: effectiveRole(user.role, r.role),
		});
	}
	if (user.role === "SCHOOL_ADMIN")
		for (const room of await db.classRoom.findMany({
			where: { schoolId: user.schoolId, members: { none: { userId: user.id } } },
			orderBy: { createdAt: "asc" },
		}))
			if (!seen.has(room.id)) {
				seen.add(room.id);
				result.push({
					id: room.id,
					name: room.name,
					grade: room.grade,
					timezone: room.timezone,
					myRole: "HOMEROOM",
				});
			}
	return result;
}

export async function createClass(user: User, input: unknown) {
	check(user.role === "SCHOOL_ADMIN" || user.role === "TEACHER", 403);
	const body = c.classInput.parse(input);
	const room = await db.classRoom.create({
		data: {
			schoolId: user.schoolId,
			name: body.name,
			grade: body.grade,
			timezone: body.timezone,
			createdBy: user.id,
			members: {
				create: { userId: user.id, role: user.role === "SCHOOL_ADMIN" ? "HOMEROOM" : "SUBJECT_TEACHER" },
			},
		},
	});
	return classView(user, room.id);
}

export async function classView(user: User, classId: string) {
	const actor = await membership(user, classId);
	const room = await db.classRoom.findUnique({ where: { id: classId } });
	check(room, 404);
	const members = await db.classMember.findMany({
		where: { classId },
		orderBy: [{ role: "asc" }, { joinedAt: "asc" }],
	});
	return {
		...room,
		myMemberId: actor.id,
		members: members.map((m) => ({
			id: m.id,
			userId: m.userId,
			role: m.role,
			label: m.label,
			active: m.active,
			untilAt: m.untilAt?.toISOString() ?? null,
			username: "",
		})),
	};
}

export async function addMember(user: User, classId: string, input: unknown) {
	const body = c.memberInput.parse(input);
	return writeClass(user, classId, async (tx, actor) => {
		check(isTeacherRole(actor.role), 403);
		const target = await tx.user.findFirst({
			where: { username: body.username, schoolId: user.schoolId, active: true },
		});
		check(target && target.role !== "PARENT", 404);
		check(effectiveRole(target.role, body.role) === body.role, 403);
		check(target.role !== "SCHOOL_ADMIN" || user.role === "SCHOOL_ADMIN", 403);
		const now = new Date();
		const prior = await tx.classMember.findUnique({
			where: { classId_userId: { classId, userId: target.id } },
		});
		const values = {
			role: body.role,
			label: body.label ?? target.username,
			untilAt: body.untilAt ? new Date(body.untilAt) : undefined,
		};
		const priorValid = !!prior && prior.active && (!prior.untilAt || prior.untilAt > now);
		const nextUntil = values.untilAt ?? prior?.untilAt ?? null;
		const nextValid = !nextUntil || nextUntil > now;
		if (!prior || !priorValid || !nextValid)
			await revokeFamilyLinks(
				tx,
				user.id,
				classId,
				target.id,
				!prior
					? "membership_added"
					: !nextValid
						? "membership_expired"
						: "membership_reactivated",
			);
		const member = await tx.classMember.upsert({
			where: { classId_userId: { classId, userId: target.id } },
			create: { classId, userId: target.id, ...values },
			update: { ...values, active: true },
		});
		await audit(tx, user.id, member.id, "relay.member.added", { classId, role: body.role });
		return member;
	});
}

export async function updateMember(user: User, classId: string, memberId: string, input: unknown) {
	const body = c.memberUpdate.parse(input);
	return writeClass(user, classId, async (tx, actor) => {
		check(isTeacherRole(actor.role), 403);
		const member = await tx.classMember.findFirst({
			where: { id: memberId, classId },
			include: { user: { select: { role: true, schoolId: true } } },
		});
		check(member && member.user.schoolId === user.schoolId, 404);
		if (body.role) check(effectiveRole(member.user.role, body.role) === body.role, 403);
		check(member.user.role !== "SCHOOL_ADMIN" || user.role === "SCHOOL_ADMIN", 403);
		await audit(tx, user.id, memberId, "relay.member.updated", {
			classId,
			role: body.role,
			active: body.active,
		});
		if (body.active === false) {
			await revokeFamilyLinks(tx, user.id, classId, member.userId, "membership_deactivated");
		}
		return tx.classMember.update({ where: { id: memberId }, data: body });
	});
}

export async function updateClass(user: User, classId: string, input: unknown) {
	const body = c.classUpdate.parse(input);
	return writeClass(user, classId, async (tx, actor) => {
		check(isTeacherRole(actor.role), 403);
		const room = await tx.classRoom.update({ where: { id: classId }, data: body });
		await audit(tx, user.id, classId, "relay.class.updated", { fields: Object.keys(body) });
		return room;
	});
}
