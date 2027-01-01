import type { Document } from "@prisma/client";
import { get, save, json, check, audit, db, type Tx } from "./core.js";
import { publicEventPayload } from "./public-content.js";
import type { TaskEvent, Artifact } from "./shared.js";
import type { Request, Response } from "express";
import { setTimeout as sleep } from "node:timers/promises";
export type Draft = {
	id: string;
	version: number;
	assignmentId: string;
	classId: string;
	title: string;
	numbers: number[];
	sourceRevision: string;
};
export type State = {
	session_id: string;
	model_id: string;
	status: string;
	artifacts: Artifact[];
	seq: number;
	draft?: Draft;
	approval_id?: string;
	clarification_id?: string;
	clarification?: object;
	session_protocol?: boolean;
	receipt?: object;
	error?: string;
	usage?: object[];
	finished?: string;
	steps?: { name: string; event: string; at: string }[];
};
export const state = (row: Document) => row.body as unknown as State;
export async function send(
	tx: Tx,
	row: Document,
	type: TaskEvent["type"],
	payload: object,
) {
	const s = state(row);
	if (
		type.startsWith("tool.") &&
		"name" in payload &&
		typeof payload.name === "string"
	) {
		s.steps ??= [];
		s.steps.push({
			name: payload.name,
			event: type,
			at: new Date().toISOString(),
		});
	}
	s.seq++;
	await save(tx, row, s);
	await tx.taskEvent.create({
		data: {
			taskId: row.id,
			seq: s.seq,
			type,
			payload: json(publicEventPayload(type, payload)),
		},
	});
}
export async function transition(
	tx: Tx,
	row: Document,
	status: string,
	details: object = {},
) {
	state(row).status = status;
	if (terminal(status)) state(row).finished = new Date().toISOString();
	await send(tx, row, "task.status", {
		status:
			state(row).session_protocol && status === "awaiting_approval"
				? "waiting_approval"
				: status,
		runtime_status: status,
	});
	if (terminal(status))
		await send(tx, row, `task.${status}` as TaskEvent["type"], details);
	await audit(tx, row.owner, row.id, status, details);
}
export function terminal(status: string) {
	return ["completed", "failed", "interrupted", "cancelled"].includes(status);
}
export async function stream(
	req: Request,
	res: Response,
	owner: string,
	id: string,
	session: string,
	kind = "task",
) {
	let n = Number(req.get("Last-Event-ID") || 0);
	const first = await get(db, owner, kind, id);
	check(Number.isSafeInteger(n) && n >= 0 && n <= state(first).seq, 400);
	const oldest = await db.taskEvent.findFirst({
		where: { taskId: id },
		orderBy: { seq: "asc" },
	});
	check(n + 1 >= (oldest?.seq ?? state(first).seq + 1), 410);
	res.set({
		"Content-Type": "text/event-stream",
		"Cache-Control": "no-store",
		"X-Accel-Buffering": "no",
	});
	res.flushHeaders();
	let beat = Date.now();
	while (!res.destroyed && !res.writableEnded) {
		const auth = await db.session.findFirst({
			where: {
				hash: session,
				owner,
				expires: { gt: new Date() },
				user: { active: true },
			},
		});
		if (!auth) break;
		const row = await get(db, owner, kind, id);
		const events = await db.taskEvent.findMany({
			where: { taskId: id, seq: { gt: n } },
			orderBy: { seq: "asc" },
			take: 100,
		});
		for (const e of events) {
			n = e.seq;
			const data = {
				...e,
				payload: publicEventPayload(e.type, e.payload),
				task_id: id,
				eventId: String(n),
			};
			if (
				!res.write(
					`id: ${n}\nevent: ${e.type}\ndata: ${JSON.stringify(data)}\n\n`,
				)
			) {
				while (res.writableNeedDrain && !res.destroyed) await sleep(100);
			}
		}
		if (kind === "task" && terminal(state(row).status) && n >= state(row).seq)
			break;
		if (Date.now() - beat > 15000) {
			res.write(": heartbeat\n\n");
			beat = Date.now();
		}
		if (events.length < 100) await sleep(300);
	}
	res.end();
}
