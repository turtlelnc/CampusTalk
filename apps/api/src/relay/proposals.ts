import { latest, requireCurrent } from "../economy/evidence.js";
import { type User, Prisma, type ImprovementProposal } from "@prisma/client";
import { db, check, json, audit } from "../core.js";
import { targetIds } from "./cases.js";
import { appendVersion, currentRule, origin, storedRule } from "./governance-store.js";
import { diffRules, proposalRule, reviewRule } from "./governance.js";
import { simulate } from "./twin-engine.js";
import { governedRule, twinPlan } from "../../../../packages/contracts/src/twin.js";
import { isTeacherRole, role, writeClass, creation, userIdsOf } from "./access.js";
import { templateById, activeRule } from "./rule-store.js";
import * as c from "./contracts.js";

async function ruleGate(
	tx: Prisma.TransactionClient,
	classId: string,
	proposal: { id: string; template: string; candidate: unknown; originalVersion: number; diff: unknown; expectedBenefit: unknown },
	mode: "pending" | "adopted",
) {
	const active = await currentRule(tx, classId, proposal.template);
	if (mode === "pending") check(active.version === proposal.originalVersion, 409, "RULE_CHANGED");
	else check(!!active.saved && origin(active.saved)?.proposalId === proposal.id, 409, "RULE_CHANGED");
	const inputRule = storedRule(proposal.candidate);
	const candidate = mode === "adopted"
		? active.rule
		: !(proposal.diff as { review?: unknown }).review
			? proposalRule(active.rule, inputRule)
			: inputRule;
	check(candidate.template === proposal.template, 422);
	const targets = (proposal.diff as { targetItems?: string[] }).targetItems;
	const review = reviewRule(candidate, active.rule, targets);
	check(!review.issues.length, 409, "UNSAFE_RULE");
	const plan = twinPlan.optional().parse((proposal.expectedBenefit as { twin?: unknown } | null)?.twin);
	if (plan) {
		const report = simulate(active.rule, active.version, candidate, plan, targets);
		check(report.netMinutes !== null, 409, "INCOMPLETE_PLAN");
	}
	return { active, candidate };
}

// Shared by proposal transitions and improvement-point review so a proposal
// cannot earn points when it could no longer be adopted.
export async function assertProposalEligible(
	tx: Prisma.TransactionClient,
	user: User,
	classId: string,
	proposal: ImprovementProposal,
	mode: "pending" | "adopted",
	stage: "observe" | "decision" = "decision",
) {
	const rule = await ruleGate(tx, classId, proposal, mode);
	const trials = await tx.trialRun.findMany({
		where: { classId, proposalId: proposal.id, status: "completed" },
		orderBy: { version: "asc" },
	});
	check(trials.length >= 2, 409, "INSUFFICIENT_TRIALS");
	const groups = new Set(trials.map((t) => t.groupLabel));
	check(groups.size >= 2, 409, "SAME_GROUP_REPEATED");
	const roster = await tx.classMember.findMany({
		where: {
			classId,
			active: true,
			user: { active: true, schoolId: user.schoolId },
			OR: [{ untilAt: null }, { untilAt: { gt: new Date() } }],
		},
		select: { id: true, userId: true, role:true },
	});
	const memberSets = trials.map((t) => userIdsOf(roster, t.memberIds as string[]));
	check(!memberSets.flat().includes(proposal.createdBy), 409, "SELF_VERIFICATION");
	check(!memberSets.flat().some((id) => id.startsWith("removed:")), 409, "INACTIVE_MEMBER");
	check(
		memberSets.some((set, i) => memberSets.some((other, j) =>
			trials[i].groupLabel !== trials[j].groupLabel && other.every((id) => !set.includes(id)),
		)),
		409,
		"SAME_MEMBERS",
	);
	for (const trial of trials) {
		const evidence = trial.evidence as { efforts?: c.EffortBody[]; original?: c.EffortBody[] };
		const independence = trial.independent as { valid?: boolean; helpRequested?: boolean; teacherInvolvement?: boolean; substitutions?: string[] };
		check(
			independence.valid && !independence.helpRequested && !independence.teacherInvolvement &&
				!independence.substitutions?.length,
			409,
			"NOT_INDEPENDENT",
		);
		check(
			[evidence.original, evidence.efforts].every((rows) =>
				rows?.length && rows.every((r) => r.end > r.start && r.person.trim())),
			409,
			"MISSING_EVIDENCE",
		);
	}
	check(
		!(await tx.trialRun.count({ where: { proposalId: proposal.id, status: { in: ["running", "assigned"] } } })),
		409,
		"OPEN_TRIALS",
	);
	check(new Set(trials.map(t=>t.groupLabel.trim().normalize("NFKC").toLowerCase())).size===trials.length,409,"SAME_GROUP_REPEATED");
 check(new Set(memberSets.flat()).size===memberSets.flat().length,409,"SAME_MEMBERS");
 const economy=stage==="decision"?requireCurrent(await latest(tx,classId,proposal.id),proposal,trials,new Map(roster.map(m=>[m.id,m.role]))):undefined;
 return { ...rule, trials, roster, economy };
}

// ---- 改进提案与交接 ----
export async function proposeImprovement(user: User, classId: string, input: unknown) {
	await role(user, classId);
	const body = c.proposalCreate.parse(input);
	const current = await activeRule(user, classId, body.template);
	const inputRule = governedRule.parse(body.candidate);
	check(inputRule.template === body.template, 422);
	const plan = twinPlan.optional().parse(body.expectedBenefit?.twin);
	if (plan) check(body.expected_version !== undefined, 422, "BASE_VERSION_REQUIRED");
	const candidate = plan ? inputRule : proposalRule(current.rule, inputRule);
	const targetItems = body.template === "equipment-return" ?
		(body.targetItems?.length ? body.targetItems : targetIds()) : [];
	const twin = plan ? simulate(current.rule, current.version, candidate, plan, targetItems) : undefined;
	const review = twin?.after.review ?? reviewRule(candidate, current.rule, targetItems);
	const diff = {
		...diffRules(current.rule, candidate),
		targetItems,
		verification: review.verification,
		review,
		twin,
	};
	return writeClass(user, classId, async (tx) => {
		const request = await creation(tx, user, classId, "proposal", body);
		if (request.replay)
			return proposalView(
				await tx.improvementProposal.findFirstOrThrow({ where: { id: request.id, classId } }),
			);
		const active = await tx.workflowRule.findFirst({
			where: { classId, template: body.template, status: "active" },
		});
		check((active?.version ?? 0) === current.version, 409, "RULE_CHANGED");
		if (body.expected_version !== undefined)
			check(body.expected_version === current.version, 409, "RULE_CHANGED");
		const proposal = await tx.improvementProposal.create({
			data: {
				id: request.id,
				classId,
				schoolId: user.schoolId,
				template: body.template,
				title: body.title,
				originalVersion: current.version,
				candidate: json(candidate),
				diff: json(diff),
				expectedBenefit: body.expectedBenefit ? json(body.expectedBenefit) : Prisma.JsonNull,
				risk: body.risk ? json(body.risk) : Prisma.JsonNull,
				evidenceRequirements: body.evidenceRequirements
					? json(body.evidenceRequirements)
					: Prisma.JsonNull,
				rollback: body.rollback ? json(body.rollback) : Prisma.JsonNull,
				status: "proposed",
				createdBy: user.id,
			},
		});
		await audit(tx, user.id, proposal.id, "relay.proposal.created", {
			classId, template: body.template, baseVersion: current.version,
			issues: review.issues, model: twin?.model,
		});
		return proposalView(proposal);
	});
}

function proposalView(p: {
	id: string;
	classId: string;
	template: string;
	title: string;
	originalVersion: number;
	candidate: unknown;
	diff: unknown;
	expectedBenefit: unknown;
	risk: unknown;
	evidenceRequirements: unknown;
	rollback: unknown;
	status: string;
	createdBy: string;
	revision: number;
	createdAt: Date;
	updatedAt: Date;
}) {
	return {
		...p,
		candidate: p.candidate as object,
		diff: p.diff as object,
		expectedBenefit: p.expectedBenefit as object | null,
		risk: p.risk as object | null,
		evidenceRequirements: p.evidenceRequirements as object | null,
		rollback: p.rollback as object | null,
		createdAt: p.createdAt.toISOString(),
		updatedAt: p.updatedAt.toISOString(),
	};
}

export async function listProposals(user: User, classId: string) {
	await role(user, classId);
	const rows = await db.improvementProposal.findMany({
		where: { classId },
		orderBy: { createdAt: "desc" },
		take: 50,
	});
	return rows.map(proposalView);
}

// 提案生命周期：逐一限定合法转换、责任人、权限、守卫和审计。
export async function proposalTransition(
	user: User,
	classId: string,
	proposalId: string,
	input: unknown,
) {
	const body = c.proposalTransition.parse(input);
	return writeClass(user, classId, async (tx, actor) => {
		const p = await tx.improvementProposal.findFirst({ where: { id: proposalId, classId } });
		check(p, 404);
		const transitions: Record<string, string[]> = {
			proposed: ["pending_approval", "rejected"],
			pending_approval: ["trial", "rejected"],
			trial: ["pending_settlement", "paused", "rejected"],
			paused: ["trial", "rejected"],
			pending_settlement: ["adopted", "rejected"],
			adopted: ["superseded"],
			rejected: [],
			superseded: [],
		};
		// 权限先于状态机：需要教师审批的转换先行校验，不向未授权者泄露状态机。
		check(
			isTeacherRole(actor.role) || (body.status === "pending_approval" && p.createdBy === user.id),
			403,
		);
		if (body.expected_revision !== undefined) check(body.expected_revision === p.revision);
		check(transitions[p.status].includes(body.status), 409, "INVALID_TRANSITION");
		const gate = ["trial", "pending_settlement", "adopted"].includes(body.status);
		if (body.status === "trial") await ruleGate(tx, classId, p, "pending");
		const adoption = gate && body.status !== "trial"
			? await assertProposalEligible(tx, user, classId, p, "pending")
			: undefined;
		if (body.status === "adopted" && adoption)
			await appendVersion(tx, user, classId, adoption.active.saved, adoption.candidate, { proposalId: p.id });
		const updated = await tx.improvementProposal.update({
			where: { id: proposalId },
			data: { status: body.status, revision: { increment: 1 } },
		});
		await audit(tx, user.id, p.id, "relay.proposal.transition", {
			classId,
			from: p.status,
			economy: adoption?.economy,
			to: body.status,
			revision: updated.revision,
		});
		return proposalView(updated);
	});
}

// 独立接班视图：从干净上下文开始，仅带卡片和必要数据。
export async function handoverCard(user: User, classId: string, proposalId: string) {
	await role(user, classId);
	const p = await db.improvementProposal.findFirst({ where: { id: proposalId, classId } });
	check(p, 404);
	const candidate = c.ruleSchema.parse(p.candidate);
	const template = templateById(p.template);
	return {
		proposalId: p.id,
		title: p.title,
		template: p.template,
		templateTitle: template.title,
		purpose: candidate.goal,
		steps: candidate.steps.map((s) => ({
			id: s.id,
			label: s.label,
			kind: s.kind,
			role: s.role,
			control: s.control,
		})),
		acceptance: candidate.checks,
		exceptions: candidate.exceptions,
		help: { hint: "遇到问题先按异常分支处理，再报告求助。求助不扣分。" },
		rollback: p.rollback ?? null,
	};
}
