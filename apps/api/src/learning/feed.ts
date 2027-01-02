import type { LearningEvent, LearningRecipient, User } from "@prisma/client";
import * as c from "../../../../packages/contracts/src/learning.js";
import { audit, check, create, db, hash, json, type Tx } from "../core.js";
import { creation, writeClass } from "../relay/access.js";
import { audience, linksFor, roster, staff } from "./boundary.js";
import { revisionOf } from "./once.js";
import { advance } from "./loop.js";

const parentReceipt = (parent: string, event: string, student: string) =>
	hash(["family-read", parent, event, student]);
const pageSize = 12;
export async function loadFeed(
	u: User,
	classId: string,
	raw: unknown,
): Promise<c.Feed> {
	const { childId, cursor } = c.listInput.parse(raw);
	return db.$transaction(async (tx) => {
		const studentId = await audience(tx, u, classId, childId);
		const students = studentId ? [] : await roster(tx, u.schoolId, classId);
		const links = studentId ? [] : await linksFor(tx, u, classId);
		const names = new Map(students.map((s) => [s.id, s.name]));
		const where = {
			classId,
			...(studentId ? { recipients: { some: { studentId } } } : {}),
		};
		if (cursor) {
			const anchor = await tx.learningEvent.findFirst({
				where: { ...where, id: cursor },
				select: { id: true },
			});
			check(anchor?.id === cursor, 400);
		}
		const rows = await tx.learningEvent.findMany({
			where,
			orderBy: [{ createdAt: "desc" }, { id: "desc" }],
			take: pageSize + 1,
			...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
			include: {
				recipients: { where: { studentId }, orderBy: { studentId: "asc" } },
			},
		});
		const receipts =
			studentId && u.role === "PARENT"
				? new Set(
						(
							await tx.document.findMany({
								where: {
									owner: u.id,
									kind: "family-read",
									dedupe: {
										in: rows.map((r) => parentReceipt(u.id, r.id, studentId)),
									},
								},
								select: { dedupe: true },
							})
						).map((x) => x.dedupe),
					)
				: new Set<string>();
		const items = rows
			.slice(0, pageSize)
			.map((row) =>
				project(
					row,
					u,
					names,
					studentId
						? receipts.has(parentReceipt(u.id, row.id, studentId))
						: false,
				),
			);
		return {
			students,
			links,
			items,
			next_cursor: rows.length > pageSize ? items[pageSize - 1].id : null,
		};
	});
}

function snapshot(row: LearningRecipient) {
	const p = c.progress.parse(row.progress);
	return {
		stage: p.stage,
		step: p.step,
		pending: p.pending,
		due: p.due,
		read: !!row.readAt,
		revision: row.revision,
		updatedAt: row.updatedAt.toISOString(),
		entries: p.entries,
	};
}

// Construct projections from an allow-list. Never spread the source document
// or teacher keys into a recipient response, even for a previous revision.
export function project(
	event: LearningEvent & { recipients: LearningRecipient[] },
	u: User,
	names: Map<string, string>,
	read: boolean,
) {
	const draft = c.draft.parse(event.content);
	const s = draft.source;
	const reference =
		s.kind === "MSH" ? s.assignmentId + " #" + s.number : s.reference;
	const issuedAt = event.createdAt.toISOString();
	const proof = c.proof.parse({
		kind: s.kind,
		reference,
		revision: revisionOf(draft),
		version: event.version,
		at: issuedAt,
		scope: staff(u) ? "class" : u.role === "STUDENT" ? "self" : "family",
		dependency: event.previousId,
		status:
			event.state !== "published"
				? "superseded"
				: s.kind === "MSH"
					? "reviewed_import"
					: "teacher_confirmed",
		method: s.kind === "MSH" ? "reviewed_question" : "teacher_selection",
	});
	const base = {
		id: event.id,
		state: event.state,
		title: draft.title,
		topic: draft.topic,
		issuedAt,
		proof,
		nextUpdate: draft.nextUpdate,
	};
	if (staff(u)) {
		const recipients = event.recipients.map((r) => ({
			...snapshot(r),
			id: r.studentId,
			name: names.get(r.studentId) ?? r.studentId,
		}));
		return c.teacherView.parse({
			...base,
			role: "teacher",
			draft,
			recipients,
			read: recipients.filter((r) => r.read).length,
			verified: recipients.filter((r) => r.stage === "verified").length,
			pending: recipients.filter((r) => r.pending).length,
		});
	}
	if (event.state !== "published")
		return c.publication.parse({ ...base, role: "expired" });
	check(event.recipients.length === 1, 403);
	const row = event.recipients[0];
	const { entries, ...progress } = snapshot(row);
	if (u.role === "STUDENT") {
		check(row.studentId === u.id, 403);
		const p = c.progress.parse(row.progress);
		return c.studentView.parse({
			...base,
			role: "student",
			note: draft.studentNote,
			question: (p.step === "variant" ? draft.variant : draft.original)
				.question,
			hints: draft.hints.slice(0, p.hints),
			progress: { ...progress, entries },
		});
	}
	check(u.role === "PARENT", 403);
	return c.familyView.parse({
		...base,
		role: "parent",
		note: draft.familyNote,
		progress: {
			...progress,
			read,
			completedOriginal: entries.some(
				(x) => x.step === "original" && x.outcome === "correct",
			),
			verifiedAt:
				progress.stage === "verified" ? (entries.at(-1)?.at ?? null) : null,
		},
	});
}

async function recipient(
	tx: Tx,
	classId: string,
	eventId: string,
	studentId: string,
) {
	const row = await tx.learningRecipient.findFirst({
		where: { eventId, studentId, event: { classId } },
		include: { event: true },
	});
	check(row?.eventId === eventId && row.studentId === studentId, 403);
	return row;
}

export async function activity(
	u: User,
	classId: string,
	eventId: string,
	raw: unknown,
) {
	const input = c.activityInput.parse(raw);
	const action = input.action;
	return writeClass(u, classId, async (tx) => {
		const self = await audience(tx, u, classId);
		check(action.kind === "assess" ? staff(u) : u.role === "STUDENT", 403);
		const studentId = action.kind === "assess" ? action.studentId : self;
		check(studentId, 403);
		const row = await recipient(tx, classId, eventId, studentId);
		const req = await creation(tx, u, classId, "learn:" + eventId, input);
		if (req.replay)
			return { id: row.id, revision: input.expected_revision + 1 };
		check(row.event.state === "published", 409, "SOURCE_CHANGED");
		check(row.revision === input.expected_revision, 409, "PROGRESS_CHANGED");
		if (action.kind === "assess")
			check(
				(await roster(tx, u.schoolId, classId)).some((m) => m.id === studentId),
				403,
			);
		const now = new Date();
		const progress = advance(
			c.progress.parse(row.progress),
			c.draft.parse(row.event.content),
			action,
			now,
		);
		const next = await tx.learningRecipient.update({
			where: { id: row.id, revision: row.revision },
			data: {
				progress: json(progress),
				readAt: row.readAt ?? now,
				revision: { increment: 1 },
			},
			select: { id: true, revision: true },
		});
		await audit(tx, u.id, row.id, "learning." + action.kind, {
			eventId,
			classId,
			version: row.event.version,
			stage: progress.stage,
			revision: next.revision,
		});
		return next;
	});
}

export async function acknowledge(
	u: User,
	classId: string,
	eventId: string,
	raw: unknown,
) {
	const { childId } = c.listInput.pick({ childId: true }).parse(raw);
	return db.$transaction(async (tx) => {
		await tx.$queryRaw`SELECT id FROM ClassRoom WHERE id=${classId} AND schoolId=${u.schoolId} FOR UPDATE`;
		const studentId = await audience(tx, u, classId, childId);
		check(studentId, 403);
		const row = await recipient(tx, classId, eventId, studentId);
		check(row.event.state === "published", 409, "SOURCE_CHANGED");
		if (u.role === "PARENT") {
			const dedupe = parentReceipt(u.id, eventId, studentId);
			if (await tx.document.findUnique({ where: { dedupe } }))
				return { id: eventId };
			await create(
				tx,
				u.id,
				"family-read",
				{ studentId },
				eventId,
				undefined,
				dedupe,
			);
		} else {
			if (row.readAt) return { id: eventId };
			await tx.learningRecipient.update({
				where: { id: row.id },
				data: { readAt: new Date() },
			});
		}
		await audit(tx, u.id, eventId, "learning.read", { classId, studentId });
		return { id: eventId };
	});
}

// Bounded intent lookup over the same projections as the UI. The question never
// selects an identity or grants a tool. No prompt or model is needed for this path.
export async function ask(u: User, classId: string, raw: unknown) {
	check(u.role === "PARENT" || u.role === "STUDENT", 403);
	const { question: q, childId } = c.askInput.parse(raw);
	const data = await loadFeed(u, classId, { childId });
	const intent =
		/完成|重做过|已做|done|finish|complete|retried successfully/i.test(q)
			? "completed"
			: /帮助|幫助|支持|配合|support|help/i.test(q)
				? "support"
				: /复习|複習|复盤|review|revise/i.test(q)
					? "review"
					: /关注|關注|处理|處理|错题|錯題|focus|attention|mistake/i.test(q)
						? "focus"
						: /今日|今天|进度|進度|下一步|today|progress|next/i.test(q)
							? "next"
							: "unknown";
	const items = data.items.flatMap((v) => {
		if ((v.role !== "student" && v.role !== "parent") || intent === "unknown")
			return [];
		const p = v.progress;
		const redone =
			v.role === "parent"
				? v.progress.completedOriginal
				: v.progress.entries.some(
						(e) => e.step === "original" && e.outcome === "correct",
					);
		if (
			(intent === "completed" && !redone) ||
			(intent === "review" && !p.due) ||
			(intent === "focus" && p.stage === "verified")
		)
			return [];
		return [
			{
				id: v.id,
				title: v.title,
				topic: v.topic,
				stage: p.stage,
				step: p.step,
				due: p.due,
				note: v.note,
				proof: v.proof,
			},
		];
	});
	return c.reply.parse({ intent, items, more: !!data.next_cursor });
}
