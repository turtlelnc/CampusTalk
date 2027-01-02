import { type User, Prisma } from "@prisma/client";
import { db, check, json, audit, hash } from "../core.js";
import { businessKeyFor, defaultConfig, settlementChecks, type PointKind } from "./points.js";
import { isTeacherRole, membership, writeClass, activeMember, userIdsOf } from "./access.js";
import * as c from "./contracts.js";
import { assertProposalEligible } from "./proposals.js";

// ---- 积分 ----
export async function settlePoints(user: User, classId: string, input: unknown) {
	const body = c.pointsSettle.parse(input);
	const { kind, recipientType } = body;
	const recipientId = body.recipientId.trim();
	const points = body.points ?? defaultConfig[kind].points;
	return writeClass(user, classId, async (tx, actor) => {
		check(isTeacherRole(actor.role), 403);
		check(recipientId && !recipientId.includes("|"), 422);
		if (recipientType === "person")
			await activeMember(tx, classId, user.schoolId, { userId: recipientId });
		if (recipientType === "class") check(recipientId === classId, 422);
		const taskId = kind === "duty" ? body.taskId : undefined;
		const proposalId = kind === "improvement" ? body.proposalId : undefined;
		const trialId = kind === "verification" ? body.trialId : undefined;
		const eventRef = kind === "public" || kind === "verification" ? body.eventRef?.trim() : undefined;
		let proof: {recordId:string;digest:string;revision:number}|undefined;
		let ruleVersion = kind === "public" ? body.ruleVersion?.trim() : undefined;
		if (kind === "duty") {
			check(taskId, 422, "TASK_REFERENCE_REQUIRED");
			const task = await tx.relayTask.findFirst({ where: { id: taskId, classId } });
			check(task && task.id === taskId, 422, "TASK_NOT_FOUND");
			check(task.status === "completed", 409, "TASK_NOT_COMPLETED");
		} else if (kind === "improvement") {
			check(proposalId, 422, "PROPOSAL_REFERENCE_REQUIRED");
			const proposal = await tx.improvementProposal.findFirst({ where: { id: proposalId, classId } });
			check(proposal && proposal.id === proposalId, 422, "PROPOSAL_NOT_FOUND");
			check(proposal.status==="adopted",409,"ADOPTION_REQUIRED");
   proof=(await assertProposalEligible(tx,user,classId,proposal,"adopted")).economy;
   ruleVersion = body.ruleVersion?.trim() || proposal.id;
		} else if (kind === "verification") {
			check(trialId && eventRef, 422, "VERIFICATION_REFERENCE_REQUIRED");
			const trial = await tx.trialRun.findFirst({ where: { id: trialId, classId } });
			check(trial && trial.id === trialId, 422, "TRIAL_NOT_FOUND");
			check(trial.status === "completed", 409, "TRIAL_NOT_COMPLETED");
		} else check(ruleVersion && eventRef, 422, "PUBLIC_REFERENCE_REQUIRED");

		check(!ruleVersion?.includes("|") && !eventRef?.includes("|"), 422);
		const references = { taskId, trialId, eventRef, ruleVersion, proposalId };
		const identity = { kind, recipientType, recipientId, ...references, scope: classId };
		// Preserve old keys and database collation. Only oversized keys, which
		// previously could not be stored, use a fixed-length digest.
		const legacy = businessKeyFor(identity);
		const businessKey = legacy.length <= 191 ? legacy : "relay:" + hash(identity);
		const existing = await tx.pointLedger.findFirst({
			where: {
				classId,
				kind,
				recipientType,
				recipientId,
				...references,
				// One adopted proposal represents one contribution. A supplied
				// label cannot create another credit for the same recipient.
				ruleVersion: kind === "improvement" ? undefined : ruleVersion,
				reversingOf: null,
			},
		});
		if (existing) {
			check(existing.points === points, 409, "SETTLEMENT_CONFLICT");
			if (kind === "improvement" && body.ruleVersion?.trim())
				check(existing.ruleVersion === ruleVersion, 409, "SETTLEMENT_CONFLICT");
			if(proof&&existing.status==="pending"&&(existing.evidence as {digest?:string})?.digest!==proof.digest){
    await audit(tx,user.id,existing.id,"relay.points.revalidated",proof);
    return ledgerView(await tx.pointLedger.update({where:{id:existing.id},data:{evidence:json(proof)}}));
   }
   return ledgerView(existing);
		}
		if(proof) check(!(await tx.pointLedger.findFirst({where:{classId,kind,proposalId,reversingOf:null}})),409,"SETTLEMENT_CONFLICT");
  const entry = await tx.pointLedger.create({
			data: {
				schoolId: user.schoolId,
				classId,
				recipientType,
				recipientId,
				...references,
				points,
				kind,
				reason: body.reason,
				evidence: json(proof ?? body.evidence ?? {}),
				status: "pending",
				businessKey,
				operatorId: user.id,
			},
		});
		await audit(tx, user.id, entry.id, "relay.points.pending", { classId, kind, points });
		return ledgerView(entry);
	});
}

function ledgerView(e: {
	id: string;
	schoolId: string;
	classId: string;
	recipientType: string;
	recipientId: string;
	taskId: string | null;
	ruleVersion: string | null;
	proposalId: string | null;
	trialId: string | null;
	eventRef: string | null;
	points: number;
	kind: string;
	reason: string;
	evidence: unknown;
	status: string;
	businessKey: string;
	operatorId: string;
	reviewerId: string | null;
	reversingOf: string | null;
	reversedBy: string | null;
	createdAt: Date;
}) {
	return { ...e, evidence: e.evidence as object, createdAt: e.createdAt.toISOString() };
}

export async function reviewPoints(user: User, classId: string, entryId: string, input: unknown) {
	const body = c.pointsReview.parse(input);
	return writeClass(user, classId, async (tx, actor) => {
		check(isTeacherRole(actor.role), 403);
		const entry = await tx.pointLedger.findFirst({ where: { id: entryId, classId } });
		check(entry, 404);
		check(entry.status === "pending", 409);
		if (body.approve && entry.kind === "improvement") {
			const proposal = entry.proposalId
				? await tx.improvementProposal.findFirst({ where: { id: entry.proposalId, classId } })
				: null;
			check(proposal, 422, "PROPOSAL_REQUIRED");
			check(["pending_settlement", "adopted"].includes(proposal.status), 409, "INSUFFICIENT_TRIALS");
			const { trials, roster, economy } = await assertProposalEligible(
				tx,
				user,
				classId,
				proposal,
				proposal.status === "adopted" ? "adopted" : "pending",
			);
			check(proposal.status==="adopted"&&economy&&economy.digest===(entry.evidence as {digest?:string})?.digest,409,"STALE_EVIDENCE");
			check(!(await tx.pointLedger.findFirst({where:{classId,proposalId:proposal.id,kind:"improvement",status:"approved",reversingOf:null}})),409,"SETTLEMENT_CONFLICT");
   const checks = settlementChecks(entry.kind as PointKind, {
				proposerIds: [proposal.createdBy],
				trialGroupIds: trials.flatMap((t) => userIdsOf(roster, t.memberIds as string[])),
				verificationTrialIds: trials.map((t) => t.id),
				verificationRef: entry.trialId ?? "",
			});
			const blocked = checks.find((x) => x.blocked);
			check(!blocked, 409, blocked?.code ?? "SETTLEMENT_BLOCKED");
		}
		const updated = await tx.pointLedger.update({
			where: { id: entryId },
			data: { status: body.approve ? "approved" : "rejected", reviewerId: user.id },
		});
		await audit(tx, user.id, entry.id, "relay.points.reviewed", { classId, status: updated.status });
		return ledgerView(updated);
	});
}

export async function pointsSummary(user: User, classId: string) {
	return db.$transaction(async (tx) => {
		const actor = await membership(user, classId, tx);
		const staff = isTeacherRole(actor.role);
		const where: Prisma.PointLedgerWhereInput = {
			classId,
			schoolId: user.schoolId,
			...(staff
				? {}
				: { OR: [{ recipientType: "person", recipientId: user.id }, { recipientType: "class" }] }),
		};
		const rows = await tx.pointLedger.findMany({
			where,
			orderBy: [{ createdAt: "desc" }, { id: "desc" }],
			take: 200,
		});
		// History is a bounded window. Balances cover every booked row in
		// the same database snapshot, including both halves of a reversal.
		const amounts = await tx.pointLedger.groupBy({
			by: ["recipientType", "recipientId"],
			where: { ...where, status: { in: ["approved", "reversed"] } },
			_sum: { points: true },
		});
		const totals = (type: string) =>
			amounts
				.filter((row) => row.recipientType === type)
				.map((row) => ({ id: row.recipientId, points: row._sum.points ?? 0 }));
		const appeals = await tx.pointAppeal.findMany({
			where: { ledger: where, claimantId: staff ? undefined : user.id },
			orderBy: [{ createdAt: "desc" }, { id: "desc" }],
			take: 100,
		});
		return {
			persons: totals("person"),
			groups: totals("group"),
			public: totals("class").reduce((sum, row) => sum + row.points, 0),
			entries: rows.map(ledgerView),
			appeals: appeals.map((a) => ({
				...a,
				createdAt: a.createdAt.toISOString(),
				decidedAt: a.decidedAt?.toISOString() ?? null,
			})),
		};
	});
}

export async function appealPoints(user: User, classId: string, entryId: string, input: unknown) {
	const body = c.appealCreate.parse(input);
	return writeClass(user, classId, async (tx, actor) => {
		const entry = await tx.pointLedger.findFirst({ where: { id: entryId, classId } });
		check(entry, 404);
		check(
			isTeacherRole(actor.role) ||
				entry.recipientType === "class" ||
				(entry.recipientType === "person" && entry.recipientId === user.id),
			403,
		);
		check(entry.status === "approved" && !entry.reversingOf, 409, "NOT_SETTLED");
		const previous = await tx.pointAppeal.findUnique({ where: { ledgerId: entry.id } });
		if (previous) {
			check(
				previous.status === "open" && previous.claimantId === user.id && previous.reason === body.reason,
				409,
				"APPEAL_EXISTS",
			);
			return previous;
		}
		const appeal = await tx.pointAppeal.create({
			data: { ledgerId: entry.id, claimantId: user.id, reason: body.reason, status: "open" },
		});
		await audit(tx, user.id, appeal.id, "relay.appeal.opened", { classId, entryId });
		return appeal;
	});
}

export async function decideAppeal(user: User, classId: string, appealId: string, input: unknown) {
	const body = c.appealDecide.parse(input);
	return writeClass(user, classId, async (tx, actor) => {
		check(isTeacherRole(actor.role), 403);
		const appeal = await tx.pointAppeal.findUnique({
			where: { id: appealId },
			include: { ledger: true },
		});
		check(appeal && appeal.ledger.classId === classId, 404);
		check(
			appeal.status === "open" && appeal.ledger.status === "approved" && !appeal.ledger.reversingOf,
			409,
		);
		check(appeal.claimantId !== user.id, 403, "SELF_REVIEW");
		const updated = await tx.pointAppeal.update({
			where: { id: appealId },
			data: { status: "resolved", decision: body.decision, decidedBy: user.id, decidedAt: new Date() },
		});
		if (body.decision === "upheld") {
			// 有依据的追加冲正：新增负值条目，原条目保留。
			const entry = appeal.ledger;
			const key = "rev|" + entry.id;
			const reversal = await tx.pointLedger.create({
				data: {
					schoolId: entry.schoolId,
					classId: entry.classId,
					recipientType: entry.recipientType,
					recipientId: entry.recipientId,
					points: -entry.points,
					kind: entry.kind,
					reason: "申诉成立，冲正：" + body.reason,
					evidence: json({ appealId }),
					status: "approved",
					businessKey: key,
					operatorId: user.id,
					reviewerId: user.id,
					reversingOf: entry.id,
				},
			});
			await tx.pointLedger.update({
				where: { id: entry.id },
				data: { status: "reversed", reversedBy: reversal.id },
			});
		}
		await audit(tx, user.id, appealId, "relay.appeal.decided", {
			classId,
			decision: body.decision,
			reason: body.reason,
		});
		return updated;
	});
}
