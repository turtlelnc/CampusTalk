import { type User } from "@prisma/client";
import { z } from "zod";
import { db, check, create, hash, uid, type Tx } from "../core.js";
import * as c from "./contracts.js";

export type RelayRole = "HOMEROOM" | "SUBJECT_TEACHER" | "REP" | "MONITOR" | "MEMBER";

export const isTeacherRole = (r: string) => r === "HOMEROOM" || r === "SUBJECT_TEACHER";

export function effectiveRole(account: string, assigned: string): RelayRole {
	if (account === "SCHOOL_ADMIN") return "HOMEROOM";
	if (isTeacherRole(assigned) && account !== "TEACHER") return "MEMBER";
	return c.memberInput.shape.role.parse(assigned);
}

export async function membership(user: User, classId: string, tx: Tx = db) {
	const room = await tx.classRoom.findFirst({
		where: { id: classId, schoolId: user.schoolId },
		select: { id: true },
	});
	check(room?.id === classId, 403, "NOT_CLASS_MEMBER");
	const member = await tx.classMember.findUnique({
		where: { classId_userId: { classId, userId: user.id } },
	});
	if (!member) {
		check(user.role === "SCHOOL_ADMIN", 403, "NOT_CLASS_MEMBER");
		return { id: "", role: "HOMEROOM" as const };
	}
	check(member.active, 403, "MEMBER_INACTIVE");
	check(!member.untilAt || member.untilAt.getTime() > Date.now(), 403, "TERM_EXPIRED");
	return { id: member.id, role: effectiveRole(user.role, member.role) };
}

export async function role(user: User, classId: string) {
	return (await membership(user, classId)).role;
}

// Lock before the first consistent read. Membership changes and mutations of the
// same class share this order. No network or model calls inside the transaction.
export async function writeClass<T>(
	user: User,
	classId: string,
	work: (tx: Tx, actor: { id: string; role: RelayRole }) => Promise<T>,
) {
	return db.$transaction(async (tx) => {
		await tx.$queryRaw`SELECT id FROM ClassRoom WHERE id = ${classId} AND schoolId = ${user.schoolId} FOR UPDATE`;
		const actor = await tx.user.findFirst({
			where: { id: user.id, active: true, schoolId: user.schoolId, role: user.role },
		});
		check(actor, 403);
		return work(tx, await membership(actor, classId, tx));
	});
}

// A class lock serializes creation and replay. Persist only identifiers and a
// fingerprint so a replay always reads the resource under current permissions.
export async function creation(
	tx: Tx,
	user: User,
	classId: string,
	operation: string,
	body: { client_request_id?: string },
) {
	const id = uid();
	if (!body.client_request_id) return { id, replay: false };
	const dedupe = hash(["relay", user.schoolId, user.id, classId, operation, body.client_request_id]);
	const fingerprint = hash(body);
	const previous = await tx.document.findUnique({ where: { dedupe }, select: { body: true } });
	if (previous) {
		const prior = z.object({ id: c.id, fingerprint: c.id }).parse(previous.body);
		check(prior.fingerprint === fingerprint);
		return { id: prior.id, replay: true };
	}
	await create(tx, user.id, "relay-request", { id, fingerprint }, classId, uid(), dedupe);
	return { id, replay: false };
}

export async function activeMember(
	tx: Tx,
	classId: string,
	schoolId: string,
	ref: { id: string } | { userId: string },
) {
	const member = await tx.classMember.findFirst({
		where: {
			...ref,
			classId,
			active: true,
			user: { active: true, schoolId },
			OR: [{ untilAt: null }, { untilAt: { gt: new Date() } }],
		},
	});
	check(
		member && ("id" in ref ? member.id === ref.id : member.userId === ref.userId),
		422,
		"INACTIVE_MEMBER",
	);
	return member;
}

// 将 ClassMember.id 列表解析为去重后的 User.id 列表，用于独立性判定（与提案人 User.id 比较）。
export function userIdsOf(rows: { id: string; userId: string }[], ids: string[]) {
	const map = new Map(rows.map((r) => [r.id.toLowerCase(), r.userId]));
	return [
		...new Set(ids.map((id) => map.get(id.toLowerCase()) ?? "removed:" + id.toLowerCase())),
	].sort();
}
