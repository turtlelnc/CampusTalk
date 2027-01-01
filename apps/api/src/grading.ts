import type { User, Document } from "@prisma/client";
import {
	db,
	uid,
	get,
	save,
	create,
	hash,
	check,
	audit,
	permit,
	Failure,
	type Tx,
} from "./core.js";
import { state, transition, send } from "./events.js";
import { connect } from "./campus.js";
type Target = { classId: string; assignmentId: string; studentId: string };
async function prepare(
	actor: User,
	target: Target,
	ids: string[],
	signal: AbortSignal,
) {
	permit(actor, "homework:publish");
	check(
		ids.length && ids.length <= 5 && new Set(ids).size === ids.length,
		422,
		"ATTACHMENT_REQUIRED",
	);
	const api = await connect(actor, "MSH", target.classId, signal);
	const identity = api.target(target.assignmentId, target.studentId);
	const assignment = (await api.list()).items.find(
		(x) => x.id === target.assignmentId,
	);
	check(assignment, 403);
	const files = await Promise.all(
		ids.map(async (id) => {
			const doc = await get(db, actor.id, "file", id);
			check(doc.bytes, 422);
			const bytes = doc.bytes,
				magic = Buffer.from(bytes.slice(0, 8)).toString("hex");
			const ext = magic.startsWith("ffd8ff")
				? "jpeg"
				: magic === "89504e470d0a1a0a"
					? "png"
					: magic.startsWith("255044462d")
						? "pdf"
						: null;
			check(ext, 422, "UNSUPPORTED_ATTACHMENT");
			return {
				bytes,
				type: ext === "pdf" ? "application/pdf" : `image/${ext}`,
				ext,
				name: (doc.body as { name: string }).name,
			};
		}),
	);
	const revision = hash([
		identity,
		assignment,
		files.map((f) => hash(Buffer.from(f.bytes).toString("base64"))),
	]);
	return { files, revision, api, assignment };
}
export async function gradeRequest(
	actor: User,
	target: Target,
	files: string[],
	signal: AbortSignal,
) {
	const prep = await prepare(actor, target, files, signal);
	return {
		result: { requiresApproval: true },
		artifacts: [],
		commit: async (tx: Tx, row: Document) => {
			const approval_id = uid(),
				operation = {
					tool_id: "grade_homework",
					summary: `提交至 MSH 批改（可能按校方设置自动复核） · ${prep.assignment.title} · ${prep.api.groupLabel} · 学生 ${prep.api.studentLabel(target.studentId) ?? target.studentId} · ${prep.files.map((x) => x.name).join("、")}`,
					arguments: { ...target, files, revision: prep.revision },
				};
			const data = {
				approval_id,
				taskId: row.id,
				userId: actor.id,
				operation,
				operation_hash: `sha256:${hash([row.id, approval_id, operation])}`,
				expires_at: new Date(Date.now() + 600000).toISOString(),
				status: "pending",
			};
			await create(tx, actor.id, "approval", data, row.id, approval_id);
			state(row).approval_id = approval_id;
			await transition(tx, row, "awaiting_approval");
			await send(tx, row, "approval.required", data);
		},
	};
}
export async function gradeDecision(user: User, p: Document, choice: string) {
	const row = await get(db, user.id, "task", p.parent);
	const a = p.body as unknown as {
		operation: { arguments: Target & { files: string[]; revision: string } };
		status: string;
		expires_at: string;
		receipt?: { submissionId: string; recognized: boolean };
		error?: string;
	};
	const args = a.operation.arguments;
	check(
		state(row).approval_id === p.id &&
			state(row).status === "awaiting_approval" &&
			a.status === "pending",
	);
	const expires = Date.parse(a.expires_at);
	if (choice === "reject" || expires <= Date.now()) {
		a.status = choice === "reject" ? "rejected" : "expired";
		await db.$transaction(async (tx) => {
			await save(tx, p, a);
			await send(tx, row, "approval.resolved", {
				approval_id: p.id,
				status: a.status,
			});
			await transition(tx, row, "cancelled", { reason: a.status });
		});
		check(a.status !== "expired");
		return a;
	}
	const actor = await db.user.findUniqueOrThrow({ where: { id: user.id } });
	const prep = await prepare(
		actor,
		args,
		args.files,
		AbortSignal.timeout(120000),
	);
	check(prep.revision === args.revision, 409, "SOURCE_CHANGED");
	await db.$transaction(async (tx) => {
		check(expires > Date.now());
		await create(
			tx,
			user.id,
			"grading",
			{ approval_id: p.id },
			row.id,
			uid(),
			hash(["grade", user.id, args.revision]),
		);
		a.status = "executing";
		await save(tx, p, a);
		await audit(tx, user.id, p.id, "grading.approved", {
			revision: args.revision,
		});
		await transition(tx, row, "running");
	});
	let summary = "";
	try {
		const submissionId = await prep.api.upload(
			args.assignmentId,
			args.studentId,
			prep.files,
		);
		a.receipt = { submissionId, recognized: false };
		await save(db, p, a);
		const result = await prep.api.recognize(submissionId);
		summary = `共 ${result.items.length} 题。${result.score === null ? "" : `初评 ${result.score} / ${result.scoreTotal} 分。`}`;
		a.receipt.recognized = true;
		a.status = "executed";
	} catch {
		a.status = "failed";
		a.error = "VERIFY_IN_MSH";
	}
	await db.$transaction(async (tx) => {
		await save(tx, p, a);
		await audit(tx, user.id, p.id, `grading.${a.status}`, {
			receipt: a.receipt,
		});
		state(row).receipt = a.receipt;
		state(row).error = a.error;
		await send(tx, row, "approval.resolved", {
			approval_id: p.id,
			status: a.status,
		});
		const content = a.error
			? "请在 MSH 核实批改结果，系统不会重复提交。"
			: `MSH 已完成批改。${summary}请在作业工作台核对批改明细。`;
		await create(
			tx,
			user.id,
			"message",
			{
				task_id: row.id,
				role: "assistant",
				content:
					content + (a.receipt ? ` 提交编号 ${a.receipt.submissionId}` : ""),
			},
			row.parent,
		);
		await transition(tx, row, a.error ? "failed" : "completed", {
			result: a.receipt,
			error: a.error,
		});
	});
	if (a.error) throw new Failure(502, a.error);
	return a;
}
