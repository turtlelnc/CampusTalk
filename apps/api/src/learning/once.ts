import type { User } from "@prisma/client";
import { z } from "zod";
import * as c from "../../../../packages/contracts/src/learning.js";
import { id } from "../shared.js";
import { audit, db, check, digest, hash, json, type Tx } from "../core.js";
import { connect } from "../campus.js";
import { creation, writeClass, isTeacherRole } from "../relay/access.js";
import { roster, staff, teacher } from "./boundary.js";
import { initial } from "./loop.js";

export async function loadHomework(u: User, classId: string, query: unknown) {
	await teacher(db, u, classId);
	const { assignmentId } = z
		.strictObject({ assignmentId: id.optional() })
		.parse(query);
	const api = await connect(u, "MSH", classId, AbortSignal.timeout(12000));
	if (!assignmentId)
		return {
			items: (await api.list()).items.map(({ id, title }) => ({
				id,
				name: title,
			})),
		};
	const row = await api.homework(assignmentId);
	return c.homework.parse({
		id: assignmentId,
		title: row.assignment.title,
		revision: row.source.revision,
		questions: row.questions,
	});
}
async function verifySource(u: User, classId: string, input: c.Draft) {
	await teacher(db, u, classId);
	const s = input.source;
	if (s.kind === "manual") return;
	const result = await loadHomework(u, classId, {
		assignmentId: s.assignmentId,
	});
	check(
		"questions" in result && result.revision === s.revision,
		409,
		"SOURCE_CHANGED",
	);
	const question = result.questions.find((q) => q.number === s.number);
	check(
		question &&
			question.prompt.trim() === input.original.question &&
			(!question.topic.trim() || question.topic.trim() === input.topic),
		409,
		"SOURCE_CHANGED",
	);
}

function sourceKey(input: c.Draft) {
	const s = input.source;
	return hash(
		s.kind === "MSH"
			? ["MSH", s.assignmentId, s.number]
			: ["manual", s.reference.normalize("NFKC").toLowerCase()],
	);
}
export function revisionOf(input: c.Draft) {
	return input.source.kind === "MSH"
		? input.source.revision
		: digest("manual/" + JSON.stringify(input));
}

async function prepare(tx: Tx, u: User, classId: string, draft: c.Draft) {
	const recipients = (await roster(tx, u.schoolId, classId)).filter((x) =>
		draft.studentIds.includes(x.id),
	);
	check(
		recipients.length === draft.studentIds.length,
		422,
		"INVALID_RECIPIENT",
	);
	const key = sourceKey(draft);
	const current = await tx.learningEvent.findFirst({
		where: { classId, sourceKey: key },
		orderBy: { version: "desc" },
	});
	check((current?.id ?? undefined) === draft.replaces, 409, "SOURCE_CHANGED");
	check(
		!current ||
			hash({ ...c.draft.parse(current.content), replaces: undefined }) !==
				hash({ ...draft, replaces: undefined }),
		409,
		"NO_CHANGE",
	);
	const version = (current?.version ?? 0) + 1;
	const parents = await tx.familyLink.findMany({
		where: { classId, studentId: { in: draft.studentIds }, state: "active" },
		select: { id: true, revision: true },
		orderBy: { id: "asc" },
	});
	const preview = digest(
		JSON.stringify([
			"learning-preview",
			u.schoolId,
			u.id,
			classId,
			version,
			draft,
			recipients,
			parents,
		]),
	);
	return {
		key,
		current,
		result: c.preview.parse({
			preview,
			version,
			recipients,
			teacher: {
				note: draft.teacherNote,
				count: recipients.length,
				topic: draft.topic,
				parents: parents.length,
			},
			student: { note: draft.studentNote, question: draft.original.question },
			family: { note: draft.familyNote, nextUpdate: draft.nextUpdate },
		}),
	};
}
export async function preview(u: User, classId: string, raw: unknown) {
	const draft = c.draft.parse(raw);
	await verifySource(u, classId, draft);
	return (await prepare(db, u, classId, draft)).result;
}

export async function publish(u: User, classId: string, raw: unknown) {
	const input = c.publishInput.parse(raw);
	const { draft } = input;
	// No remote I/O under the class lock. A receipt can be replayed without MSH.
	await teacher(db, u, classId);
	const replay = await db.document.findUnique({
		where: {
			dedupe: hash([
				"relay",
				u.schoolId,
				u.id,
				classId,
				"feedback",
				input.client_request_id,
			]),
		},
		select: { id: true },
	});
	if (!replay) await verifySource(u, classId, draft);
	return writeClass(u, classId, async (tx, actor) => {
		check(staff(u) && isTeacherRole(actor.role), 403);
		const req = await creation(tx, u, classId, "feedback", input);
		const select = { id: true, version: true };
		if (req.replay)
			return tx.learningEvent.findFirstOrThrow({
				where: { id: req.id, classId, authorId: u.id },
				select,
			});
		check(!replay, 409);
		const { key, current, result } = await prepare(tx, u, classId, draft);
		check(result.preview === input.preview, 409, "PREVIEW_CHANGED");
		check(
			Date.parse(draft.nextUpdate) > Date.now(),
			422,
			"INVALID_FEEDBACK_TIME",
		);
		if (current) {
			const updated = await tx.learningEvent.updateMany({
				where: { id: current.id, state: "published" },
				data: { state: "superseded" },
			});
			check(updated.count === 1);
			await audit(tx, u.id, current.id, "feedback.superseded", {
				replacement: req.id,
				classId,
			});
		}
		const event = await tx.learningEvent.create({
			data: {
				id: req.id,
				classId,
				authorId: u.id,
				version: result.version,
				state: "published",
				sourceKey: key,
				previousId: current?.id,
				content: json(draft),
				recipients: {
					createMany: {
						data: draft.studentIds.map((studentId) => ({
							studentId,
							progress: json(initial()),
						})),
					},
				},
			},
			select,
		});
		await audit(tx, u.id, event.id, "feedback.published", {
			classId,
			version: event.version,
			revision: revisionOf(draft),
			previous: current?.id,
			recipientCount: draft.studentIds.length,
			source: draft.source.kind,
		});
		return event;
	});
}
