import { gradeDecision } from "./grading.js";
import type { Document, User } from "@prisma/client";
import {
	db,
	documentRefs,
	lockDocument,
	get,
	save,
	hash,
	check,
	create,
	uid,
	audit,
	permit,
	Failure,
	type Tx,
} from "./core.js";
import { state, send, transition, type Draft } from "./events.js";
import { connect } from "./campus.js";
import { decision, edit, artifact } from "./shared.js";
type Approval = {
	approval_id: string;
	taskId: string;
	userId: string;
	operation_hash: string;
	expires_at: string;
	operation: { summary: string; tool_id: string; arguments: Draft };
	status: string;
	receipt?: object;
	error?: string;
};
const read = (r: Document) => r.body as unknown as Approval;
export async function propose(
	tx: Tx,
	row: Document,
	draft: Draft,
	sources: unknown,
) {
	const id = uid(),
		operation = {
			summary: `确认发布重练作业 ${draft.title}`,
			tool_id: "publish_assignment",
			arguments: draft,
		},
		expires_at = new Date(Date.now() + 600000).toISOString();
	const operation_hash = `sha256:${hash([row.owner, row.id, id, draft.version, draft.sourceRevision, draft.numbers, draft.title, draft.classId, draft.assignmentId])}`;
	const data: Approval = {
		approval_id: id,
		taskId: row.id,
		userId: row.owner,
		operation_hash,
		expires_at,
		operation,
		status: "pending",
	};
	await create(tx, row.owner, "approval", data, row.id, id);
	const s = state(row);
	s.draft = draft;
	s.approval_id = id;
	const { assignmentId, classId, title, numbers } = draft;
	const a = artifact.parse({
		id: draft.id,
		type: "draft",
		version: draft.version,
		title,
		data: { assignmentId, classId, title, numbers },
		sources,
	});
	s.artifacts = [...s.artifacts.filter((x) => x.id !== a.id), a];
	await send(tx, row, "artifact.upsert", a);
	await transition(tx, row, "awaiting_approval");
	await send(tx, row, "approval.required", data);
}
export async function expire(tx: Tx, row: Document) {
	const id = state(row).approval_id;
	if (!id) return;
	const p = await get(tx, row.owner, "approval", id);
	check(read(p).status === "pending");
	await save(tx, p, { ...read(p), status: "expired" });
	await send(tx, row, "approval.resolved", {
		approval_id: id,
		status: "expired",
	});
}
export async function expirePending() {
	const now = new Date();
	const pending = documentRefs({
		kind: "approval",
		body: { path: "$.status", equals: "pending" },
		AND: [{ body: { path: "$.expires_at", lte: now.toISOString() } }],
	});
	for await (const ref of pending) {
		await db.$transaction(async (tx) => {
			await lockDocument(tx, ref.owner, ref.parent);
			const p = await get(tx, ref.owner, "approval", ref.id);
			if (
				read(p).status !== "pending" ||
				Date.parse(read(p).expires_at) > now.getTime()
			)
				return;
			const row = await get(tx, p.owner, "task", p.parent);
			if (
				state(row).approval_id !== p.id ||
				state(row).status !== "awaiting_approval"
			)
				return;
			await expire(tx, row);
			await transition(tx, row, "cancelled", { reason: "expired" });
		});
	}
}
export async function revise(
	user: User,
	id: string,
	draftId: string,
	body: unknown,
) {
	permit(user, "homework:publish");
	const input = edit.parse(body),
		row = await get(db, user.id, "task", id),
		d = state(row).draft;
	check(
		d &&
			d.id === draftId &&
			d.version === input.expected_revision &&
			state(row).status === "awaiting_approval",
	);
	const api = await connect(user, "MSH", d.classId, AbortSignal.timeout(15000)),
		data = await api.homework(d.assignmentId);
	check(data.source.revision === d.sourceRevision);
	check(
		input.numbers.every((n) => data.questions.some((q) => q.number === n)),
		422,
	);
	return db.$transaction(async (tx) => {
		await expire(tx, row);
		const draft = {
			...d,
			numbers: input.numbers,
			title: input.title,
			version: d.version + 1,
		};
		const preview = artifact.parse({
			id: uid(),
			version: draft.version,
			title: "发布预览",
			type: "table",
			sources: [data.source],
			data: {
				columns: ["题号", "题干"],
				rows: data.questions
					.filter((q) => draft.numbers.includes(q.number))
					.map((q) => [q.number, q.prompt]),
			},
		});
		state(row).artifacts.push(preview);
		await send(tx, row, "artifact.upsert", preview);
		await propose(tx, row, draft, [data.source]);
		return draft;
	});
}
export async function decide(user: User, id: string, body: unknown) {
	const input = decision.parse(body);
	const p = await get(db, user.id, "approval", id),
		a = read(p);
	check(a.operation_hash === input.operation_hash);
	if (a.status === "executed" && input.decision === "approve") return a;
	check(a.status === "pending");
	if (a.operation.tool_id === "grade_homework")
		return gradeDecision(user, p, input.decision);
	const row = await get(db, user.id, "task", p.parent),
		s = state(row),
		d = s.draft;
	check(
		d &&
			s.approval_id === id &&
			s.status === "awaiting_approval" &&
			hash(d) === hash(a.operation.arguments),
	);
	const expired = Date.parse(a.expires_at) <= Date.now();
	if (expired || input.decision === "reject") {
		a.status = expired ? "expired" : "rejected";
		await db.$transaction(async (tx) => {
			await save(tx, p, a);
			await send(tx, row, "approval.resolved", {
				approval_id: id,
				status: a.status,
			});
			await transition(tx, row, "cancelled", { reason: a.status });
		});
		check(!expired);
		return a;
	}
	const actor = await db.user.findUniqueOrThrow({ where: { id: user.id } });
	permit(actor, "homework:publish");
	const api = await connect(
		actor,
		"MSH",
		d.classId,
		AbortSignal.timeout(20000),
	);
	const latest = await api.homework(d.assignmentId);
	check(
		latest.source.revision === d.sourceRevision &&
			d.numbers.every((n) => latest.questions.some((q) => q.number === n)),
		409,
		"SOURCE_CHANGED",
	);
	edit.parse({
		expected_revision: d.version,
		numbers: d.numbers,
		title: d.title,
	});
	check(process.env.MSH_PUBLISH === "true", 503, "PUBLISH_DISABLED");
	await db.$transaction(async (tx) => {
		check(Date.parse(a.expires_at) > Date.now());
		const key = hash([
			"publish",
			user.id,
			d.assignmentId,
			d.sourceRevision,
			[...d.numbers].sort((x, y) => x - y),
		]);
		await create(
			tx,
			user.id,
			"publication",
			{ approval_id: id },
			row.id,
			uid(),
			key,
		);
		a.status = "approved";
		await save(tx, p, a);
		await audit(tx, user.id, id, "approved", {
			operation_hash: a.operation_hash,
		});
		a.status = "executing";
		await save(tx, p, a);
		await transition(tx, row, "running");
	});
	// Never retry an external write, including after process loss or local commit failure.
	try {
		a.receipt = await api.publish(d.assignmentId, d.numbers, d.title);
		a.status = "executed";
	} catch {
		a.status = "failed";
		a.error = "VERIFY_IN_MSH";
	}
	await db.$transaction(async (tx) => {
		await save(tx, p, a);
		await audit(tx, user.id, id, a.status, {
			receipt: a.receipt,
			error: a.error,
		});
		state(row).receipt = a.receipt;
		state(row).error = a.error;
		await create(
			tx,
			user.id,
			"message",
			{
				task_id: row.id,
				role: "assistant",
				content: a.error
					? "请在 MSH 核实发布状态，系统不会重复提交。"
					: `重练作业已发布，回执编号 ${(a.receipt as { id: string }).id}`,
			},
			row.parent,
		);
		await send(tx, row, "approval.resolved", {
			approval_id: id,
			status: a.status,
		});
		await transition(tx, row, a.error ? "failed" : "completed", {
			result: a.receipt,
			error: a.error,
		});
	});
	if (a.error) throw new Failure(502, a.error);
	return a;
}
