import type { User } from "@prisma/client";
import { z } from "zod";
import { db, check, json, type Tx } from "../core.js";
import { Prisma } from "@prisma/client";
import * as c from "./contracts.js";
import { metrics, type Rule, type Step } from "./rule.js";
import { all181, first169, targetIds, binaryRules, demoTwist } from "./cases.js";
import { findCounterexamples, enumerateCandidates, evaluateEdit } from "./optimize.js";
import { netBenefit, type Effort } from "./benefit.js";
import {
	businessKeyFor,
	defaultConfig,
	settlementChecks,
	summaries,
	type LedgerEntry,
	type PointKind,
} from "./points.js";
import { templates, templateById } from "./templates.js";

// CampusRelay 领域服务：任务与排班、规则版本与试行、交接与验证、积分与申诉。
// REST 动作、Agent 工具和界面复用同一业务校验；服务器决定能力，不靠隐藏按钮授权。

export type RelayRole =
	| "HOMEROOM"
	| "SUBJECT_TEACHER"
	| "REP"
	| "MONITOR"
	| "MEMBER";

type MemberView = {
	id: string;
	classId: string;
	userId: string;
	role: string;
	label: string | null;
	active: boolean;
	untilAt: Date | null;
};

// 统一的班级身份解析：校验班级属于本人学校、成员在岗且未过期；
// 同校学校管理员即使缺少 ClassMember 记录，也按班主任处理（id 为空，不参与任务分派）。
async function membership(user: User, classId: string): Promise<MemberView> {
	const room = await db.classRoom.findUnique({ where: { id: classId } });
	check(room && room.schoolId === user.schoolId, 403, "NOT_CLASS_MEMBER");
	const member = await db.classMember.findFirst({
		where: { classId, userId: user.id },
	});
	if (member) {
		check(member.active, 403, "MEMBER_INACTIVE");
		check(!member.untilAt || member.untilAt.getTime() > Date.now(), 403, "TERM_EXPIRED");
		return member;
	}
	if (user.role === "SCHOOL_ADMIN")
		return {
			id: "",
			classId,
			userId: user.id,
			role: "HOMEROOM",
			label: null,
			active: true,
			untilAt: null,
		};
	check(false, 403, "NOT_CLASS_MEMBER");
}

async function role(user: User, classId: string) {
	const member = await membership(user, classId);
	check(member.active, 403);
	if (user.role === "SCHOOL_ADMIN") return "HOMEROOM" as const;
	return member.role as RelayRole;
}

const isTeacherRole = (r: RelayRole) => r === "HOMEROOM" || r === "SUBJECT_TEACHER";

// 将 ClassMember.id 列表解析为去重后的 User.id 列表，用于独立性判定（与提案人 User.id 比较）。
function userIdsOf(rows: { id: string; userId: string }[], ids: string[]) {
	const map = new Map(rows.map((r) => [r.id, r.userId]));
	return [...new Set(ids.map((id) => map.get(id) ?? "removed:" + id))].sort();
}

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
			myRole: (user.role === "SCHOOL_ADMIN" ? "HOMEROOM" : r.role) as RelayRole,
		});
	}
	if (user.role === "SCHOOL_ADMIN")
		for (const room of await db.classRoom.findMany({
			where: { schoolId: user.schoolId },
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
		},
	});
	await db.classMember.create({
		data: {
			classId: room.id,
			userId: user.id,
			role: user.role === "SCHOOL_ADMIN" ? "HOMEROOM" : "SUBJECT_TEACHER",
		},
	});
	return classView(user, room.id);
}

export async function classView(user: User, classId: string) {
	await role(user, classId);
	const room = await db.classRoom.findUnique({ where: { id: classId } });
	check(room, 404);
	const members = await db.classMember.findMany({
		where: { classId },
		orderBy: [{ role: "asc" }, { joinedAt: "asc" }],
	});
	return {
		...room,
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
	check(isTeacherRole(await role(user, classId)), 403);
	const body = c.memberInput.parse(input);
	const target = await db.user.findFirst({
		where: { username: body.username, schoolId: user.schoolId },
	});
	check(target, 404);
	return db.classMember.upsert({
		where: { classId_userId: { classId, userId: target.id } },
		create: {
			classId,
			userId: target.id,
			role: body.role,
			label: body.label ?? target.username,
			untilAt: body.untilAt ? new Date(body.untilAt) : null,
		},
		update: { role: body.role, active: true, label: body.label ?? target.username },
	});
}

export async function updateMember(user: User, classId: string, memberId: string, input: unknown) {
	check(isTeacherRole(await role(user, classId)), 403);
	const body = c.memberUpdate.parse(input);
	const member = await db.classMember.findFirst({ where: { id: memberId, classId } });
	check(member, 404);
	return db.classMember.update({
		where: { id: memberId },
		data: {
			role: body.role ?? member.role,
			active: body.active ?? member.active,
			label: body.label ?? member.label,
		},
	});
}

export function templateList() {
	return templates.map((t) => ({
		id: t.id,
		title: t.title,
		description: t.description,
		roles: t.roles,
		defaultSteps: t.defaultRule.steps.map((s) => ({
			id: s.id,
			label: s.label,
			kind: s.kind,
			role: s.role,
			manualMinutes: s.manualMinutes,
			operations: s.operations,
			control: s.control,
		})),
	}));
}

export async function activeRule(user: User, classId: string, template: string) {
	await role(user, classId);
	const saved = await db.workflowRule.findFirst({
		where: { classId, template, status: "active" },
		orderBy: { version: "desc" },
	});
	if (saved) return { saved: true, rule: c.ruleSchema.parse(saved.body), id: saved.id, version: saved.version, title: saved.title };
	return { saved: false, rule: templateById(template).defaultRule, id: "", version: 0, title: templateById(template).defaultRule.title };
}

export async function saveRule(user: User, classId: string, input: unknown) {
	check(isTeacherRole(await role(user, classId)), 403);
	const body = c.ruleSave.parse(input);
	const rule = c.ruleSchema.parse(body.rule);
	check(rule.template === body.template, 422);
	const status = body.status ?? "active";
	return db.$transaction(async (tx) => {
		// 只有新版本激活时才替换生效规则；保存草稿不得让当前规则失效或回退到默认规则。
		if (status === "active")
			await tx.workflowRule.updateMany({
				where: { classId, template: body.template, status: "active" },
				data: { status: "superseded" },
			});
		const latest = await tx.workflowRule.findFirst({
			where: { classId, template: body.template },
			orderBy: { version: "desc" },
		});
		const version = (latest?.version ?? 0) + 1;
		return tx.workflowRule.create({
			data: {
				classId,
				template: body.template,
				version,
				title: rule.title,
				body: json(rule),
				status,
				createdBy: user.id,
			},
		});
	});
}

// 运行验证：169/181 例、反例、候选简化。演示视图与引擎共用同一实现。
export async function runVerification(user: User, input: unknown) {
	const body = c.verifyInput.parse(input);
	const rule = c.ruleSchema.parse(body.rule);
	const set = body.set ?? "all181";
	const items = body.customScenarios?.length
		? c.scenarioSchema.array().parse(body.customScenarios)
		: set === "first169"
			? first169(body.targetItems?.length ? body.targetItems : targetIds())
			: all181(body.targetItems?.length ? body.targetItems : targetIds());
	const m = metrics(rule, items);
	const { pairs } = findCounterexamples(rule, items);
	const { edits, checked, of, note } = enumerateCandidates(rule);
	const candidates = edits.map((edit) => {
		const r = evaluateEdit(rule, edit, items);
		return {
			edit,
			label: r.label,
			safe: r.safe,
			reason: r.reason,
			before: r.before,
			after: r.after,
		};
	});
	return {
		set,
		total: m.total,
		metrics: m,
		counterexamples: pairs.slice(0, 12),
		candidates,
		checkedRange: { checked, of, note },
	};
}

// ---- 班务任务 ----
async function taskEvent(tx: Tx, taskId: string, seq: number, type: string, payload: object) {
	await tx.relayEvent.create({
		data: { taskId, seq, type, payload: json(payload) },
	});
}

export async function createTask(user: User, classId: string, input: unknown) {
	check(isTeacherRole(await role(user, classId)), 403);
	const body = c.taskCreate.parse(input);
	const template = templateById(body.template);
	const payload = {
		notes: body.notes ?? "",
		evidence: body.evidence ?? [],
		rotation: body.rotation ?? null,
		escalated: false,
		targetItems: body.targetItems ?? template.targetItems ?? [],
	};
	const task = await db.relayTask.create({
		data: {
			classId,
			schoolId: user.schoolId,
			template: body.template,
			title: body.title ?? template.title,
			status: body.assigneeId ? "assigned" : "draft",
			payload: json(payload),
			recurrence: body.recurrence ? json(body.recurrence) : Prisma.JsonNull,
			dueAt: body.dueAt ? new Date(body.dueAt) : null,
			assigneeId: body.assigneeId ?? null,
			createdBy: user.id,
		},
	});
	await taskEvent(db, task.id, 1, "task.created", { by: user.id, title: task.title });
	if (task.status === "assigned")
		await taskEvent(db, task.id, 2, "task.assigned", { assigneeId: task.assigneeId });
	return taskView(user, classId, task.id);
}

export async function listTasks(user: User, classId: string, query: Record<string, unknown>) {
	await role(user, classId);
	const { status, template, assigneeId } = query;
	const rows = await db.relayTask.findMany({
		where: {
			classId,
			...(typeof status === "string" ? { status } : {}),
			...(typeof template === "string" ? { template } : {}),
			...(typeof assigneeId === "string" ? { assigneeId } : {}),
		},
		orderBy: [{ dueAt: "asc" }, { createdAt: "desc" }],
		take: 100,
	});
	return rows.map(taskShape);
}

function taskShape(t: {
	id: string;
	classId: string;
	template: string;
	title: string;
	status: string;
	payload: unknown;
	recurrence: unknown;
	dueAt: Date | null;
	assigneeId: string | null;
	createdBy: string;
	revision: number;
	createdAt: Date;
	updatedAt: Date;
}) {
	return {
		...t,
		payload: t.payload as object,
		recurrence: t.recurrence as object | null,
		dueAt: t.dueAt?.toISOString() ?? null,
		createdAt: t.createdAt.toISOString(),
		updatedAt: t.updatedAt.toISOString(),
	};
}

export async function taskView(user: User, classId: string, taskId: string) {
	await role(user, classId);
	const task = await db.relayTask.findFirst({ where: { id: taskId, classId } });
	check(task, 404);
	const events = await db.relayEvent.findMany({
		where: { taskId },
		orderBy: { seq: "asc" },
		take: 200,
	});
	return {
		...taskShape(task),
		last_seq: events.length ? events[events.length - 1].seq : 0,
		events: events.map((e) => ({
			seq: e.seq,
			type: e.type,
			timestamp: e.timestamp.toISOString(),
			payload: e.payload,
		})),
	};
}

// 班务任务动作：分派、接单、登记事实、提交佐证、核验、补证、异常升级、交接、取消。
export async function taskAction(user: User, classId: string, taskId: string, input: unknown) {
	const r = await role(user, classId);
	const body = c.taskAction.parse(input);
	await db.$transaction(async (tx) => {
		await tx.$queryRaw`SELECT id FROM RelayTask WHERE id = ${taskId} AND classId = ${classId} FOR UPDATE`;
		const task = await tx.relayTask.findFirst({ where: { id: taskId, classId } });
		check(task, 404);
		const payload = task.payload as Record<string, unknown>;
		const events = await tx.relayEvent.count({ where: { taskId } });
		const seq = events + 1;
		const emit = (type: string, data: object) => taskEvent(tx, taskId, seq, type, data);
		const transition = (status: string, event: string, data: object) =>
			tx.relayTask
				.update({ where: { id: taskId }, data: { status, revision: { increment: 1 } } })
				.then(() => taskEvent(tx, taskId, seq, event, data));
		const me = await membership(user, classId);
		const allowed: Record<string, boolean> = {
			assign: isTeacherRole(r) && task.status === "draft",
			reassign: isTeacherRole(r) && task.status !== "completed" && task.status !== "cancelled",
			start: task.status === "assigned" && task.assigneeId === me.id,
			submit_evidence:
				["running", "needs_evidence"].includes(task.status) && task.assigneeId === me.id,
			verify: isTeacherRole(r) && ["needs_verification", "needs_evidence"].includes(task.status),
			request_help: task.assigneeId === me.id && ["assigned", "running"].includes(task.status),
			report_issue: task.assigneeId === me.id && task.status !== "cancelled",
			handover: task.assigneeId === me.id && task.status !== "completed" && task.status !== "cancelled",
			rotate: isTeacherRole(r) && task.status !== "cancelled",
			cancel: isTeacherRole(r) && task.status !== "completed" && task.status !== "cancelled",
		};
		check(allowed[body.action], 403);
		switch (body.action) {
			case "assign": {
				await tx.relayTask.update({
					where: { id: taskId },
					data: { assigneeId: c.id.parse(body.assigneeId), status: "assigned" },
				});
				await emit("task.assigned", { assigneeId: body.assigneeId, by: user.id });
				break;
			}
			case "reassign": {
				await tx.relayTask.update({
					where: { id: taskId },
					data: { assigneeId: c.id.parse(body.assigneeId) },
				});
				await emit("task.reassigned", { from: task.assigneeId, to: body.assigneeId, by: user.id });
				break;
			}
			case "start": {
				await transition("running", "task.started", { by: user.id });
				break;
			}
			case "submit_evidence": {
				const evidence = c.evidenceInput.parse(body.evidence);
				const list = (payload.evidence as unknown[]) ?? [];
				payload.evidence = [...list, { by: user.id, at: new Date().toISOString(), ...evidence }];
				await tx.relayTask.update({
					where: { id: taskId },
					data: { payload: json(payload), status: "needs_verification" },
				});
				await emit("task.evidence", { by: user.id });
				break;
			}
			case "verify": {
				const next = body.pass ? "completed" : "needs_evidence";
				await tx.relayTask.update({
					where: { id: taskId },
					data: {
						status: next,
						payload: json({ ...payload, verifiedBy: user.id, verifiedAt: new Date().toISOString() }),
					},
				});
				await emit(next === "completed" ? "task.completed" : "task.needs_evidence", {
					by: user.id,
					pass: body.pass,
				});
				break;
			}
			case "request_help": {
				await emit("task.help_requested", { by: user.id, note: body.note });
				break;
			}
			case "report_issue": {
				payload.escalated = true;
				await tx.relayTask.update({ where: { id: taskId }, data: { payload: json(payload) } });
				await emit("task.issue", { by: user.id, note: body.note });
				break;
			}
			case "handover": {
				await tx.relayTask.update({
					where: { id: taskId },
					data: { assigneeId: c.id.parse(body.assigneeId), status: "assigned" },
				});
				await emit("task.handover", { from: task.assigneeId, to: body.assigneeId, by: user.id });
				break;
			}
			case "rotate": {
				await tx.relayTask.update({
					where: { id: taskId },
					data: { assigneeId: c.id.parse(body.assigneeId), status: "assigned" },
				});
				await emit("task.rotated", { to: body.assigneeId, by: user.id });
				break;
			}
			case "cancel": {
				await transition("cancelled", "task.cancelled", { by: user.id, reason: body.note });
				break;
			}
		}
	});
	return taskView(user, classId, taskId);
}

// ---- 改进提案与交接 ----
export async function proposeImprovement(user: User, classId: string, input: unknown) {
	await role(user, classId);
	const body = c.proposalCreate.parse(input);
	const current = await activeRule(user, classId, body.template);
	const candidate = c.ruleSchema.parse(body.candidate);
	const items = all181(body.targetItems?.length ? body.targetItems : targetIds());
	const m = metrics(candidate, items);
	const costBefore = current.rule.steps.reduce((n: number, s: Step) => n + s.manualMinutes, 0);
	const costAfter = candidate.steps.reduce((n: number, s: Step) => n + s.manualMinutes, 0);
	const diff = {
		removed: current.rule.steps.filter((s: Step) => !candidate.steps.some((x) => x.id === s.id)).map((s) => s.id),
		added: candidate.steps.filter((s: Step) => !current.rule.steps.some((x) => x.id === s.id)).map((s) => s.id),
		minutesBefore: costBefore,
		minutesAfter: costAfter,
		verification: m,
	};
	const proposal = await db.improvementProposal.create({
		data: {
			classId,
			schoolId: user.schoolId,
			template: body.template,
			title: body.title,
			originalVersion: current.version,
			candidate: json(candidate),
			diff: json(diff),
			expectedBenefit: body.expectedBenefit ? json(body.expectedBenefit) : Prisma.JsonNull,
			risk: body.risk ? json(body.risk) : Prisma.JsonNull,
			evidenceRequirements: body.evidenceRequirements ? json(body.evidenceRequirements) : Prisma.JsonNull,
			rollback: body.rollback ? json(body.rollback) : Prisma.JsonNull,
			status: "proposed",
			createdBy: user.id,
		},
	});
	return proposalView(proposal);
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
export async function proposalTransition(user: User, classId: string, proposalId: string, input: unknown) {
	const r = await role(user, classId);
	const body = c.proposalTransition.parse(input);
	return db.$transaction(async (tx) => {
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
		if (["trial", "pending_settlement", "adopted"].includes(body.status))
			check(isTeacherRole(r), 403);
		check(transitions[p.status].includes(body.status), 409, "INVALID_TRANSITION");
		if (body.status === "trial") {
			const candidate = c.ruleSchema.parse(p.candidate);
			const m = metrics(candidate, all181());
			check(m.misplace === 0, 409, "UNSAFE_RULE");
		}
		if (body.status === "adopted") {
			const trials = await tx.trialRun.findMany({
				where: { proposalId, status: "completed" },
				orderBy: { version: "asc" },
			});
			check(trials.length >= 2, 409, "INSUFFICIENT_TRIALS");
			const groups = new Set(trials.map((t) => t.groupLabel));
			check(groups.size >= 2, 409, "SAME_GROUP_REPEATED");
			const roster = await tx.classMember.findMany({
				where: { classId },
				select: { id: true, userId: true },
			});
			const memberSets = trials.map((t) =>
				userIdsOf(roster, t.memberIds as string[]).join(","),
			);
			check(new Set(memberSets).size >= 2, 409, "SAME_MEMBERS");
			// 采纳后替换生效规则为新版本。
			const candidate = c.ruleSchema.parse(p.candidate);
			await tx.workflowRule.updateMany({
				where: { classId, template: p.template, status: "active" },
				data: { status: "superseded" },
			});
			const latest = await tx.workflowRule.findFirst({
				where: { classId, template: p.template },
				orderBy: { version: "desc" },
			});
			await tx.workflowRule.create({
				data: {
					classId,
					template: p.template,
					version: (latest?.version ?? 0) + 1,
					title: candidate.title,
					body: json(candidate),
					status: "active",
					createdBy: user.id,
				},
			});
		}
		const updated = await tx.improvementProposal.update({
			where: { id: proposalId },
			data: { status: body.status, revision: { increment: 1 } },
		});
		return proposalView(updated);
	});
}

export async function createTrial(user: User, classId: string, proposalId: string, input: unknown) {
	await role(user, classId);
	const body = c.trialCreate.parse(input);
	const p = await db.improvementProposal.findFirst({ where: { id: proposalId, classId } });
	check(p, 404);
	check(p.status === "trial", 409, "NOT_IN_TRIAL");
	const version = (await db.trialRun.count({ where: { proposalId } })) + 1;
	// 连续两次由不同的非提案小组独立执行：成员必须是本班在岗有效成员、
	// 与上一轮不是同一批人（按 User.id 比较），且不含提案人（proposal.createdBy 是 User.id）。
	const memberIds = [...new Set(body.memberIds)].sort();
	const members = await db.classMember.findMany({ where: { classId, id: { in: memberIds } } });
	check(members.length === memberIds.length, 422, "UNKNOWN_MEMBER");
	const now = Date.now();
	for (const m of members)
		check(m.active && (!m.untilAt || m.untilAt.getTime() > now), 422, "INACTIVE_MEMBER");
	const userIds = members.map((m) => m.userId).sort();
	check(!userIds.includes(p.createdBy), 409, "PROPOSER_IN_GROUP");
	const previous = await db.trialRun.findFirst({
		where: { proposalId },
		orderBy: { version: "desc" },
	});
	if (previous) {
		const roster = await db.classMember.findMany({
			where: { classId },
			select: { id: true, userId: true },
		});
		const previousUserIds = userIdsOf(roster, previous.memberIds as string[]);
		check(userIds.join() !== previousUserIds.join(), 409, "SAME_MEMBERS");
	}
	const trial = await db.trialRun.create({
		data: {
			proposalId,
			classId,
			version,
			groupLabel: body.groupLabel,
			memberIds: json(memberIds),
			status: body.status ?? "running",
			evidence: json({ efforts: [], observations: [] }),
			independent: json({ helpRequested: false, helpNote: "", teacherInvolvement: false, substitutions: [] }),
			startedAt: new Date(),
			createdBy: user.id,
		},
	});
	return trialView(trial);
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

export async function completeTrial(user: User, classId: string, proposalId: string, trialId: string, input: unknown) {
	await role(user, classId);
	const body = c.trialComplete.parse(input);
	return db.$transaction(async (tx) => {
		const trial = await tx.trialRun.findFirst({ where: { id: trialId, proposalId, classId } });
		check(trial, 404);
		check(trial.status !== "completed" && trial.status !== "invalid", 409);
		const evidence = { efforts: body.efforts, original: body.original ?? [], observations: body.observations ?? [] };
		const independent = body.independent ?? {};
		// 未满足独立性时只影响验证资格，不影响当次班务完成。
		const valid = body.independent?.valid !== false;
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
		return trialView(updated);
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

// ---- 积分 ----
export async function settlePoints(user: User, classId: string, input: unknown) {
	check(isTeacherRole(await role(user, classId)), 403);
	const body = c.pointsSettle.parse(input);
	const kind = body.kind as PointKind;
	const points = body.points ?? defaultConfig[kind].points;
	// 按积分类型校验并规范化引用：保证唯一业务键稳定（不会因缺引用而冲突），审核也可追溯。
	let taskId = body.taskId;
	const proposalId = body.proposalId;
	let trialId = body.trialId;
	const eventRef = body.eventRef;
	let ruleVersion = body.ruleVersion;
	if (kind === "duty") {
		check(taskId?.trim(), 422, "TASK_REFERENCE_REQUIRED");
		const task = await db.relayTask.findFirst({ where: { id: taskId, classId } });
		check(task, 422, "TASK_NOT_FOUND");
		check(task.status === "completed", 409, "TASK_NOT_COMPLETED");
		taskId = task.id;
	} else if (kind === "improvement") {
		check(proposalId?.trim(), 422, "PROPOSAL_REFERENCE_REQUIRED");
		const proposal = await db.improvementProposal.findFirst({
			where: { id: proposalId, classId },
		});
		check(proposal, 422, "PROPOSAL_NOT_FOUND");
		ruleVersion = ruleVersion?.trim() || proposal.id;
	} else if (kind === "verification") {
		check(trialId?.trim() && eventRef?.trim(), 422, "VERIFICATION_REFERENCE_REQUIRED");
		const trial = await db.trialRun.findFirst({ where: { id: trialId, classId } });
		check(trial, 422, "TRIAL_NOT_FOUND");
		trialId = trial.id;
	} else if (kind === "public") {
		check(ruleVersion?.trim() && eventRef?.trim(), 422, "PUBLIC_REFERENCE_REQUIRED");
	}
	const key = businessKeyFor({
		kind,
		recipientType: body.recipientType,
		recipientId: body.recipientId,
		taskId,
		trialId,
		eventRef,
		ruleVersion,
		proposalId,
		scope: classId,
	});
	return db.$transaction(async (tx) => {
		const existing = await tx.pointLedger.findUnique({ where: { businessKey: key } });
		if (existing) return ledgerView(existing);
		return ledgerView(
			await tx.pointLedger.create({
				data: {
					schoolId: user.schoolId,
					classId,
					recipientType: body.recipientType,
					recipientId: body.recipientId,
					taskId,
					ruleVersion,
					proposalId,
					trialId,
					eventRef,
					points,
					kind,
					reason: body.reason,
					evidence: json(body.evidence ?? {}),
					status: "pending",
					businessKey: key,
					operatorId: user.id,
				},
			}),
		);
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
	check(isTeacherRole(await role(user, classId)), 403);
	const body = c.pointsReview.parse(input);
	return db.$transaction(async (tx) => {
		const entry = await tx.pointLedger.findFirst({ where: { id: entryId, classId } });
		check(entry, 404);
		check(entry.status === "pending", 409);
		if (body.approve && entry.kind === "improvement") {
			const proposal = entry.proposalId
				? await tx.improvementProposal.findFirst({ where: { id: entry.proposalId, classId } })
				: null;
			check(proposal, 422, "PROPOSAL_REQUIRED");
			const trials = await tx.trialRun.findMany({
				where: { proposalId: proposal.id, status: "completed" },
			});
			const groups = new Set(trials.map((t) => t.groupLabel));
			const roster = await tx.classMember.findMany({
				where: { classId },
				select: { id: true, userId: true },
			});
			const memberSets = trials.map((t) => userIdsOf(roster, t.memberIds as string[]).join(","));
			check(groups.size >= 2 && new Set(memberSets).size >= 2, 409, "INSUFFICIENT_TRIALS");
			const checks = settlementChecks(entry.kind as PointKind, {
				proposerIds: [proposal.createdBy],
				trialGroupIds: trials.map((t) => t.groupLabel),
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
		return ledgerView(updated);
	});
}

export async function pointsSummary(user: User, classId: string) {
	await role(user, classId);
	const rows = await db.pointLedger.findMany({ where: { classId }, orderBy: { createdAt: "desc" }, take: 200 });
	const s = summaries(rows.map(ledgerToEntry));
	const appeals = await db.pointAppeal.findMany({
		where: { ledger: { classId } },
		orderBy: { createdAt: "desc" },
		take: 100,
	});
	return {
		...s,
		entries: rows.map(ledgerView),
		appeals: appeals.map((a) => ({ ...a, createdAt: a.createdAt.toISOString(), decidedAt: a.decidedAt?.toISOString() ?? null })),
	};
}

function ledgerToEntry(e: {
	id: string;
	businessKey: string;
	kind: string;
	points: number;
	recipientType: string;
	recipientId: string;
	taskId: string | null;
	ruleVersion: string | null;
	trialId: string | null;
	eventRef: string | null;
	reason: string;
	evidence: unknown;
	status: string;
	operatorId: string;
	reviewerId: string | null;
	createdAt: Date;
}): LedgerEntry {
	return {
		id: e.id,
		businessKey: e.businessKey,
		kind: e.kind as PointKind,
		points: e.points,
		recipientType: e.recipientType as "person" | "group" | "class",
		recipientId: e.recipientId,
		taskId: e.taskId ?? undefined,
		ruleVersion: e.ruleVersion ?? undefined,
		trialId: e.trialId ?? undefined,
		eventRef: e.eventRef ?? undefined,
		reason: e.reason,
		evidence: e.evidence as Record<string, unknown>,
		status: e.status as LedgerEntry["status"],
		operatorId: e.operatorId,
		reviewerId: e.reviewerId ?? undefined,
		createdAt: e.createdAt.toISOString(),
	};
}

export async function appealPoints(user: User, classId: string, entryId: string, input: unknown) {
	await role(user, classId);
	const body = c.appealCreate.parse(input);
	const entry = await db.pointLedger.findFirst({ where: { id: entryId, classId } });
	check(entry, 404);
	check(entry.status === "approved", 409, "NOT_SETTLED");
	return db.pointAppeal.upsert({
		where: { ledgerId: entryId },
		create: { ledgerId: entryId, claimantId: user.id, reason: body.reason, status: "open" },
		update: { reason: body.reason, status: "open" },
	});
}

export async function decideAppeal(user: User, classId: string, appealId: string, input: unknown) {
	check(isTeacherRole(await role(user, classId)), 403);
	const body = c.appealDecide.parse(input);
	return db.$transaction(async (tx) => {
		const appeal = await tx.pointAppeal.findUnique({ where: { id: appealId }, include: { ledger: true } });
		check(appeal && appeal.ledger.classId === classId, 404);
		check(appeal.status === "open", 409);
		const updated = await tx.pointAppeal.update({
			where: { id: appealId },
			data: { status: "resolved", decision: body.decision, decidedBy: user.id, decidedAt: new Date() },
		});
		if (body.decision === "upheld") {
			// 有依据的追加冲正：新增负值条目，原条目保留。
			const entry = appeal.ledger;
			const key = "rev|" + entry.businessKey + "|" + appealId;
			await tx.pointLedger.create({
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
				data: { status: "reversed", reversedBy: appealId },
			});
		}
		return updated;
	});
}

// ---- 收益核算 ----
export async function benefitFor(user: User, classId: string, proposalId?: string) {
	check(isTeacherRole(await role(user, classId)), 403);
	const trials = proposalId
		? await db.trialRun.findMany({ where: { proposalId, classId } })
		: await db.trialRun.findMany({ where: { classId } });
	const records = trials.map((t) => {
		const evidence = t.evidence as { efforts?: Effort[]; original?: Effort[] };
		return {
			original: evidence.original ?? [],
			revised: evidence.efforts ?? [],
			oneTime: [],
			label: t.groupLabel + " v" + t.version,
		};
	});
	if (!records.length)
		return { status: "needs_evidence", reasons: ["暂无试行记录，不能按零处理"] };
	return netBenefit(records);
}

// 将教师确认的有效反例脱敏为回归用例。
export async function saveCounterExample(user: User, input: unknown) {
	const body = c.counterExampleInput.parse(input);
	// 班级反例：必须是该班教师；公开样例（classId 为空）：必须是在校教师或管理员。
	if (body.classId) check(isTeacherRole(await role(user, body.classId)), 403, "TEACHER_REQUIRED");
	else check(user.role === "TEACHER" || user.role === "SCHOOL_ADMIN" || user.role === "SYSTEM_ADMIN", 403, "TEACHER_REQUIRED");
	return db.counterExample.create({
		data: {
			classId: body.classId ?? null,
			template: body.template,
			version: body.version ?? 1,
			title: body.title,
			spec: json(body.spec),
			expected: body.expected,
			source: body.source ?? "reported",
			confirmedBy: user.id,
		},
	});
}

export async function updateClass(user: User, classId: string, input: unknown) {
	check(isTeacherRole(await role(user, classId)), 403);
	const body = c.classInput.partial().parse(input);
	return db.classRoom.update({
		where: { id: classId },
		data: {
			...(body.name !== undefined ? { name: body.name } : {}),
			...(body.grade !== undefined ? { grade: body.grade } : {}),
			...(body.timezone !== undefined ? { timezone: body.timezone } : {}),
		},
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

export async function listCounterExamples(user: User, input: unknown) {
	const body = z
		.object({ template: z.string().max(64), classId: z.string().max(100).optional() })
		.parse(input);
	// 读取班级记录前必须通过班级成员（或同校管理员）校验；未指定班级时只返回公开样例。
	if (body.classId) await role(user, body.classId);
	const rows = await db.counterExample.findMany({
		where: {
			template: body.template,
			...(body.classId
				? { OR: [{ classId: null }, { classId: body.classId }] }
				: { classId: null }),
		},
		orderBy: { createdAt: "desc" },
		take: 100,
	});
	return rows.map((r) => ({
		...r,
		spec: r.spec as object,
		createdAt: r.createdAt.toISOString(),
	}));
}

// 对照视图演示数据：返回四条二值规则、正常/异常样本对、169 与 181 例指标。
// 与 /relay/verify 共用同一引擎，前端不复制规则逻辑。
export function demoOverview() {
	const target = targetIds();
	const rules = binaryRules(target);
	const scenarios169 = first169(target);
	const scenarios181 = all181(target);
	const summary = Object.fromEntries(
		Object.entries(rules).map(([label, rule]) => [
			label,
			{
				first169: metrics(rule, scenarios169),
				all181: metrics(rule, scenarios181),
			},
		]),
	);
	const twist = demoTwist(target);
	return {
		target,
		flow: templateById("equipment-return").defaultRule,
		rules: Object.entries(rules).map(([label, rule]) => ({ label, rule })),
		summary,
		twist: { normal: twist.normal, abnormal: twist.abnormal },
		counts: { first169: scenarios169.length, all181: scenarios181.length },
	};
}
