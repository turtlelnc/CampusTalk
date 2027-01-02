import { type User } from "@prisma/client";
import { db, check, json, audit } from "../core.js";
import { netBenefit, type Effort } from "./benefit.js";
import { isTeacherRole, role, writeClass, creation, userIdsOf } from "./access.js";
import * as c from "./contracts.js";
import { currentRule } from "./governance-store.js";

export async function createTrial(user: User, classId: string, proposalId: string, input: unknown) {
	const body = c.trialCreate.parse(input);
	return writeClass(user, classId, async (tx, actor) => {
		check(isTeacherRole(actor.role), 403);
		const p = await tx.improvementProposal.findFirst({ where: { id: proposalId, classId } });
		check(p, 404);
		const request = await creation(tx, user, classId, "trial:" + p.id, body);
		if (request.replay)
			return trialView(
				await tx.trialRun.findFirstOrThrow({ where: { id: request.id, proposalId, classId } }),
			);
		check(p.status === "trial", 409, "NOT_IN_TRIAL");
		check((await currentRule(tx, classId, p.template)).version === p.originalVersion, 409, "RULE_CHANGED");

		// 连续两次由不同的非提案小组独立执行：成员必须是本班在岗有效成员、
		// 与上一轮不是同一批人（按 User.id 比较），且不含提案人（proposal.createdBy 是 User.id）。
		const memberIds = [...new Set(body.memberIds)].sort();
		const members = await tx.classMember.findMany({
			where: { classId, id: { in: memberIds }, user: { active: true, schoolId: user.schoolId } },
		});
		check(
			members.length === memberIds.length && members.every((m) => memberIds.includes(m.id)),
			422,
			"UNKNOWN_MEMBER",
		);
		const now = Date.now();
		for (const m of members)
			check(m.active && (!m.untilAt || m.untilAt.getTime() > now), 422, "INACTIVE_MEMBER");
		const userIds = members.map((m) => m.userId).sort();
		check(!userIds.includes(p.createdBy), 409, "PROPOSER_IN_GROUP");
		const previous = await tx.trialRun.findFirst({
			where: { proposalId },
			orderBy: { version: "desc" },
		});
		if (previous) {
			const roster = await tx.classMember.findMany({
				where: { classId },
				select: { id: true, userId: true },
			});
			const previousUserIds = userIdsOf(roster, previous.memberIds as string[]);
			check(userIds.join() !== previousUserIds.join(), 409, "SAME_MEMBERS");
		}
		const trial = await tx.trialRun.create({
			data: {
				id: request.id,
				proposalId,
				classId,
				version: (previous?.version ?? 0) + 1,
				groupLabel: body.groupLabel,
				memberIds: json(memberIds),
				status: body.status ?? "running",
				evidence: json({ efforts: [], observations: [] }),
				independent: json({
					helpRequested: false,
					helpNote: "",
					teacherInvolvement: false,
					substitutions: [],
				}),
				startedAt: new Date(),
				createdBy: user.id,
			},
		});
		await audit(tx, user.id, trial.id, "relay.trial.created", { classId, proposalId });
		return trialView(trial);
	});
}

function trialView(t: {
	id: string;
	proposalId: string;
	classId: string;
	version: number;
	groupLabel: string;
	memberIds: unknown;
	status: string;
	evidence: unknown;
	independent: unknown;
	startedAt: Date | null;
	endedAt: Date | null;
	createdBy: string;
	revision: number;
}) {
	return {
		...t,
		memberIds: t.memberIds as string[],
		evidence: t.evidence as object,
		independent: t.independent as object,
		startedAt: t.startedAt?.toISOString() ?? null,
		endedAt: t.endedAt?.toISOString() ?? null,
	};
}

export async function completeTrial(
	user: User,
	classId: string,
	proposalId: string,
	trialId: string,
	input: unknown,
) {
	const body = c.trialComplete.parse(input);
	return writeClass(user, classId, async (tx, actor) => {
		check(isTeacherRole(actor.role), 403);
		const proposal = await tx.improvementProposal.findFirst({ where: { id: proposalId, classId } });
		check(proposal?.status === "trial", 409, "NOT_IN_TRIAL");
		check((await currentRule(tx, classId, proposal.template)).version === proposal.originalVersion, 409, "RULE_CHANGED");
		check(
			body.efforts.length > 0 &&
				[...body.efforts, ...(body.original ?? [])].every((e) =>
					e.person.trim() && e.end > e.start && e.end <= Number.MAX_SAFE_INTEGER),
			422,
		);
		const trial = await tx.trialRun.findFirst({ where: { id: trialId, proposalId, classId } });
		check(trial, 404);
		check(trial.status !== "completed" && trial.status !== "invalid", 409);
		const evidence = {
			efforts: body.efforts,
			original: body.original ?? [],
			observations: body.observations ?? [],
		};
		const independent = body.independent ?? {};
		// 未满足独立性时只影响验证资格，不影响当次班务完成。
		const valid = independent.valid === true && !independent.teacherInvolvement &&
			!independent.helpRequested && !independent.substitutions?.length && !!body.original?.length;
		if (valid && (proposal.diff as { twin?: unknown }).twin)
			check(body.observations?.some((r) => typeof r.note === "string" && r.note.trim()), 422, "MISSING_EVIDENCE");
		const updated = await tx.trialRun.update({
			where: { id: trialId },
			data: {
				status: valid ? "completed" : "invalid",
				evidence: json(evidence),
				independent: json(independent),
				endedAt: new Date(),
				revision: { increment: 1 },
			},
		});
		await audit(tx, user.id, trialId, "relay.trial.finished", { proposalId, valid });
		return trialView(updated);
	});
}

export async function listTrials(user: User, classId: string, proposalId: string) {
	await role(user, classId);
	const rows = await db.trialRun.findMany({
		where: { proposalId, classId },
		orderBy: { version: "asc" },
	});
	return rows.map(trialView);
}

// ---- 收益核算 ----
export async function benefitFor(user: User, classId: string, proposalId?: string) {
	check(isTeacherRole(await role(user, classId)), 403);
	const trials = proposalId
		? await db.trialRun.findMany({ where: { proposalId, classId, status:"completed" } })
		: await db.trialRun.findMany({ where: { classId, status:"completed" } });
	const records = trials.map((t) => {
		const evidence = t.evidence as { efforts?: Effort[]; original?: Effort[] };
		return {
			original: evidence.original ?? [],
			revised: evidence.efforts ?? [],
			oneTime: [],
			label: t.groupLabel + " v" + t.version,
		};
	});
	if (!records.length) return { status: "needs_evidence", reasons: ["暂无试行记录，不能按零处理"] };
	return netBenefit(records);
}
