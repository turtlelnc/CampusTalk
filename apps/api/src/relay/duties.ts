import { type User, Prisma } from "@prisma/client";
import { db, check, json, type Tx } from "../core.js";
import { isTeacherRole, membership, writeClass, creation, activeMember } from "./access.js";
import { templateById } from "./rule-store.js";
import * as c from "./contracts.js";

// ---- 班务任务 ----
async function taskEvent(tx: Tx, taskId: string, seq: number, type: string, payload: object) {
	await tx.relayEvent.create({
		data: { taskId, seq, type, payload: json(payload) },
	});
}

export async function createTask(user: User, classId: string, input: unknown) {
	const body = c.taskCreate.parse(input);
	const template = templateById(body.template);
	const payload = {
		notes: body.notes ?? "",
		evidence: body.evidence ?? [],
		rotation: body.rotation ?? null,
		escalated: false,
		targetItems: body.targetItems ?? template.targetItems ?? [],
	};
	return writeClass(user, classId, async (tx, actor) => {
		check(isTeacherRole(actor.role), 403);
		const request = await creation(tx, user, classId, "duty", body);
		if (request.replay)
			return taskDetail(tx, await tx.relayTask.findFirstOrThrow({ where: { id: request.id, classId } }));
		if (body.assigneeId) await activeMember(tx, classId, user.schoolId, { id: body.assigneeId });
		if (body.rotation?.length) {
			const roster = await tx.classMember.findMany({
				select: { id: true },
				where: {
					classId,
					id: { in: body.rotation },
					active: true,
					user: { schoolId: user.schoolId, active: true },
					OR: [{ untilAt: null }, { untilAt: { gt: new Date() } }],
				},
			});
			check(
				roster.length === body.rotation.length && roster.every((m) => body.rotation?.includes(m.id)),
				422,
				"INACTIVE_MEMBER",
			);
		}
		const task = await tx.relayTask.create({
			data: {
				id: request.id,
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
		await taskEvent(tx, task.id, 1, "task.created", { by: user.id, title: task.title });
		if (task.status === "assigned")
			await taskEvent(tx, task.id, 2, "task.assigned", { assigneeId: task.assigneeId });
		return taskDetail(tx, task);
	});
}

export async function listTasks(user: User, classId: string, query: Record<string, unknown>) {
	const actor = await membership(user, classId);
	const { status, template, assigneeId } = query;
	if (!isTeacherRole(actor.role) && assigneeId && assigneeId !== actor.id) return [];
	const rows = await db.relayTask.findMany({
		where: {
			classId,
			...(typeof status === "string" ? { status } : {}),
			...(typeof template === "string" ? { template } : {}),
			assigneeId: isTeacherRole(actor.role)
				? typeof assigneeId === "string"
					? assigneeId
					: undefined
				: actor.id,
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
	const actor = await membership(user, classId);
	const task = await db.relayTask.findFirst({ where: { id: taskId, classId } });
	check(task, 404);
	check(isTeacherRole(actor.role) || actor.id === task.assigneeId, 403);
	return taskDetail(db, task);
}

async function taskDetail(tx: Tx, task: import("@prisma/client").RelayTask) {
	const taskId = task.id;
	const events = await tx.relayEvent.findMany({
		where: { taskId },
		orderBy: { seq: "desc" },
		take: 200,
	});
	return {
		...taskShape(task),
		last_seq: events.length ? events[0].seq : 0,
		events: events.reverse().map((e) => ({
			seq: e.seq,
			type: e.type,
			timestamp: e.timestamp.toISOString(),
			payload: e.payload,
		})),
	};
}

// 班务任务动作：分派、接单、登记事实、提交佐证、核验、补证、异常升级、交接、取消。
export async function taskAction(user: User, classId: string, taskId: string, input: unknown) {
	const body = c.taskAction.parse(input);
	return writeClass(user, classId, async (tx, me) => {
		const r = me.role;
		const task = await tx.relayTask.findFirst({ where: { id: taskId, classId } });
		check(task, 404);
		const payload = task.payload as Record<string, unknown>;
		const last = await tx.relayEvent.findFirst({
			where: { taskId },
			orderBy: { seq: "desc" },
			select: { seq: true },
		});
		const seq = (last?.seq ?? 0) + 1;
		const emit = (type: string, data: object) => taskEvent(tx, taskId, seq, type, data);
		const transition = (status: string, event: string, data: object) =>
			tx.relayTask
				.update({ where: { id: taskId }, data: { status } })
				.then(() => taskEvent(tx, taskId, seq, event, data));
		const open = !["completed", "cancelled"].includes(task.status);
		const allowed: Record<string, boolean> = {
			assign: isTeacherRole(r) && task.status === "draft",
			reassign: isTeacherRole(r) && open,
			start: task.status === "assigned" && task.assigneeId === me.id,
			submit_evidence: ["running", "needs_evidence"].includes(task.status) && task.assigneeId === me.id,
			verify: isTeacherRole(r) && task.status === "needs_verification",
			request_help: task.assigneeId === me.id && ["assigned", "running"].includes(task.status),
			report_issue: task.assigneeId === me.id && open,
			handover: task.assigneeId === me.id && open,
			rotate: isTeacherRole(r) && open,
			cancel: isTeacherRole(r) && open,
		};
		check(allowed[body.action], 403);
		if (body.expected_revision !== undefined) check(task.revision === body.expected_revision);
		if (["assign", "reassign", "rotate", "handover"].includes(body.action)) {
			const id = c.id.parse(body.assigneeId);
			check(id !== task.assigneeId, 409, "SAME_ASSIGNEE");
			await activeMember(tx, classId, user.schoolId, { id });
		}
		await tx.relayTask.update({ where: { id: taskId }, data: { revision: { increment: 1 } } });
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
					data: { assigneeId: c.id.parse(body.assigneeId), status: "assigned" },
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
				check(evidence.note?.trim() || evidence.count !== undefined || evidence.items?.length, 422);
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
				check(body.pass !== undefined, 422);
				const next = body.pass ? "completed" : "needs_evidence";
				await tx.relayTask.update({
					where: { id: taskId },
					data: {
						status: next,
						payload: json({
							...payload,
							reviewNote: body.note?.trim() ?? "",
							verifiedBy: user.id,
							verifiedAt: new Date().toISOString(),
						}),
					},
				});
				await emit(next === "completed" ? "task.completed" : "task.needs_evidence", {
					by: user.id,
					pass: body.pass,
					note: body.note?.trim() ?? "",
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
		const updated = await tx.relayTask.findUniqueOrThrow({ where: { id: taskId } });
		return taskDetail(tx, updated);
	});
}
