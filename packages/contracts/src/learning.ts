import { z } from "zod";
import { id, label, rev } from "./index.js";

const strict = z.strictObject;
const iso = z.iso.datetime();
const text = z.string().trim().min(1).max(1200);
const fingerprint = z.string().regex(/^[a-f0-9]{64}$/);
export const accountInput = strict({
	username: id,
	password: z.string().min(12).max(256),
	role: z.enum(["PARENT", "STUDENT"]),
});
export const inviteInput = strict({
	studentId: id,
	parentUsername: id,
	verified: z.literal(true),
});
export const acceptInput = strict({
	code: z
		.string()
		.trim()
		.regex(/^[a-f0-9]{32}$/),
});
export const revokeInput = strict({ expected_revision: rev });
export const linkStatus = z.enum(["invited", "active", "revoked", "expired"]);
export const familyLink = strict({
	id,
	classId: id,
	className: z.string(),
	studentId: id,
	studentName: z.string(),
	parentName: z.string().optional(),
	state: linkStatus,
	revision: rev,
});
export const invitation = strict({ code: z.string(), expiresAt: iso, id });
export const learningClass = strict({ id, name: z.string() });
export const workspace = strict({
	classes: z.array(
		learningClass.extend({ unread: z.int().nonnegative().optional() }),
	),
	links: z.array(familyLink),
	canProvision: z.boolean(),
});
export const source = z.discriminatedUnion("kind", [
	strict({ kind: z.literal("manual"), reference: label }),
	strict({
		kind: z.literal("MSH"),
		assignmentId: id,
		number: rev,
		revision: fingerprint,
	}),
]);
export const homework = strict({
	id,
	title: z.string(),
	revision: fingerprint,
	questions: z.array(
		strict({
			number: rev,
			prompt: z.string(),
			topic: z.string(),
			students: z.int().nonnegative(),
		}),
	),
});
export const exercise = strict({
	question: text,
	// Only a teacher-confirmed exact decimal may be auto-checked.
	answer: z
		.string()
		.trim()
		.regex(/^-?\d{1,15}(?:\.\d{1,10})?$/)
		.optional(),
});
export const draft = strict({
	source,
	replaces: id.optional(),
	title: label,
	topic: label,
	studentIds: z
		.array(id)
		.min(1)
		.max(80)
		.refine((a) => new Set(a).size === a.length),
	original: exercise,
	variant: exercise,
	hints: z.tuple([text, text]),
	teacherNote: text,
	studentNote: text,
	familyNote: text,
	nextUpdate: iso,
}).refine(
	(d) => d.original.question !== d.variant.question,
	"A different transfer exercise is required",
);
export type Draft = z.infer<typeof draft>;
export const publishInput = strict({
	draft,
	preview: fingerprint,
	client_request_id: id,
});
export const stages = z.enum([
	"retry",
	"understand",
	"verify",
	"review",
	"verified",
]);
export const steps = z.enum([
	"original",
	"explain",
	"variant",
	"review",
	"done",
]);
export const evidenceEntry = strict({
	at: iso,
	kind: z.enum(["hint", "attempt", "explain", "schedule", "assess"]),
	step: steps,
	outcome: z.enum(["correct", "incorrect", "pending", "recorded"]),
	text: text.optional(),
});
export const progress = strict({
	stage: stages,
	step: steps,
	hints: z.int().min(0).max(2),
	due: iso.nullable(),
	entries: z.array(evidenceEntry).max(150),
	pending: z.boolean(),
});
export type Progress = z.infer<typeof progress>;
export const activityInput = strict({
	expected_revision: rev,
	client_request_id: id,
	action: z.discriminatedUnion("kind", [
		strict({ kind: z.literal("attempt"), answer: text }),
		strict({ kind: z.literal("hint") }),
		strict({ kind: z.literal("explain"), reason: text }),
		strict({ kind: z.literal("schedule"), days: z.int().min(1).max(14) }),
		strict({
			kind: z.literal("assess"),
			studentId: id,
			correct: z.boolean(),
			reason: text,
		}),
	]),
});
export type LearningAction = z.infer<typeof activityInput>["action"];
export const person = strict({ id, name: z.string() });
export const proof = strict({
	kind: z.enum(["manual", "MSH"]),
	reference: z.string(),
	revision: fingerprint,
	version: rev,
	at: iso,
	scope: z.enum(["class", "self", "family"]),
	dependency: id.nullable(),
	status: z.enum(["teacher_confirmed", "reviewed_import", "superseded"]),
	method: z.enum(["teacher_selection", "reviewed_question"]),
});
export const preview = strict({
	preview: fingerprint,
	teacher: strict({
		note: text,
		count: rev,
		topic: label,
		parents: z.int().nonnegative(),
	}),
	student: strict({ note: text, question: text }),
	family: strict({ note: text, nextUpdate: iso }),
	recipients: z.array(person),
	version: rev,
});
export const learningBase = strict({
	id,
	title: label,
	topic: label,
	issuedAt: iso,
	nextUpdate: iso,
	state: z.enum(["published", "superseded"]),
	proof,
});
const projected = strict({
	stage: stages,
	step: steps,
	due: iso.nullable(),
	pending: z.boolean(),
	revision: rev,
	read: z.boolean(),
	updatedAt: iso,
});
export const learner = projected.extend({
	id,
	name: z.string(),
	entries: z.array(evidenceEntry),
});
export const teacherView = learningBase.extend({
	role: z.literal("teacher"),
	draft,
	recipients: z.array(learner),
	verified: z.int().nonnegative(),
	read: z.int().nonnegative(),
	pending: z.int().nonnegative(),
});
export const studentView = learningBase.extend({
	role: z.literal("student"),
	note: text,
	question: text,
	hints: z.array(text),
	progress: projected.extend({ entries: z.array(evidenceEntry) }),
});
export const familyView = learningBase.extend({
	role: z.literal("parent"),
	note: text,
	progress: projected.extend({
		completedOriginal: z.boolean(),
		verifiedAt: iso.nullable(),
	}),
});
export const publication = z.discriminatedUnion("role", [
	teacherView,
	studentView,
	familyView,
	learningBase.extend({ role: z.literal("expired") }),
]);
export type Publication = z.infer<typeof publication>;
export const feed = strict({
	items: z.array(publication),
	next_cursor: id.nullable(),
	students: z.array(person),
	links: z.array(familyLink),
});
export type Feed = z.infer<typeof feed>;
export const listInput = strict({
	childId: id.optional(),
	cursor: id.optional(),
});
export const askInput = strict({
	childId: id.optional(),
	question: z.string().trim().min(1).max(300),
});
export const reply = strict({
	intent: z.enum([
		"focus",
		"completed",
		"support",
		"review",
		"next",
		"unknown",
	]),
	items: z.array(
		strict({
			id,
			title: label,
			topic: label,
			stage: stages,
			step: steps,
			due: iso.nullable(),
			note: text,
			proof,
		}),
	),
	more: z.boolean(),
});
export const actionResult = strict({ id, revision: rev });
export const eventResult = strict({ id, version: rev });
const base = "classes/{id}/learning";
export const learningInputs: Record<string, z.ZodType> = {
	"learning/accounts": accountInput,
	"learning/accept": acceptInput,
	"learning/links/{id}/revoke": revokeInput,
	[base + "/invite"]: inviteInput,
	[base + "/preview"]: draft,
	[base + "/publish"]: publishInput,
	[base + "/ask"]: askInput,
	[base + "/{eventId}/actions"]: activityInput,
	[base + "/{eventId}/read"]: strict({ childId: id.optional() }),
};
export const learningQueries: Record<string, string[]> = {
	[base]: ["childId", "cursor"],
	[base + "/homework"]: ["assignmentId"],
};
export const learningGets = ["learning/workspace", base, base + "/homework"];
export const learningResponses: Record<string, z.ZodType> = {
	"post learning/accounts": strict({ id }),
	"post learning/accept": actionResult,
	"post learning/links/{id}/revoke": actionResult,
	"get learning/workspace": workspace,
	["get " + base]: feed,
	["get " + base + "/homework"]: z.union([
		homework,
		strict({ items: z.array(learningClass) }),
	]),
	["post " + base + "/invite"]: invitation,
	["post " + base + "/preview"]: preview,
	["post " + base + "/publish"]: eventResult,
	["post " + base + "/ask"]: reply,
	["post " + base + "/{eventId}/actions"]: actionResult,
	["post " + base + "/{eventId}/read"]: strict({ id }),
};
