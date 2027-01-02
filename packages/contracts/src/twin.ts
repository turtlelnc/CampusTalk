import { z } from "zod";
import { id, ruleInput, ruleSchema, verifyInput } from "./index.js";

// M1…Mn and T1…Tn are positional, fictional identifiers. A simulation never
// accepts a User, ClassMember or RelayTask id, a real time, or a ledger entry.
const minutes = z.number().min(0).max(1440);
const version = z.int().min(0).max(2147483647);
export const twinPlan = z.strictObject({
	members: z.array(z.strictObject({
		role: z.string().trim().min(1).max(80),
		budget: minutes,
	})).min(1).max(32),
	tasks: z.array(z.strictObject({
		start: minutes,
		deadline: minutes,
		after: z.int().min(0).max(8).describe("1-based predecessor task, 0 for no dependency"),
	})).min(1).max(8),
	setupMinutes: minutes,
	dutyPoints: z.int().min(0).max(1000),
});
export type TwinPlan = z.infer<typeof twinPlan>;
export const governedRule = ruleInput.refine((r) =>
	r.title.trim().length > 0 && r.title.length <= 120 && r.goal.length <= 2000 &&
	r.dependencies.length <= 512 && r.exceptions.length <= 128 &&
	r.steps.every((s) => s.id.length <= 100 && s.label.length <= 200 &&
		s.role.trim().length > 0 && s.role.length <= 80 && s.manualMinutes <= 1440 &&
		s.operations <= 1000000 && s.needs.length <= 32),
	"RULE_LIMIT",
);
export const twinInput = z.strictObject({
	template: id,
	expected_version: version,
	candidate: governedRule,
	replay_version: version.optional().describe("Reproduce a prior baseline, teaching staff only"),
	targetItems: verifyInput.shape.targetItems,
	plan: twinPlan,
});
export const rollbackInput = z.strictObject({
	template: id,
	expected_version: version,
	target_version: version,
	reason: z.string().trim().min(1).max(500),
	client_request_id: id,
});
export const historyQuery = z.strictObject({
	template: id,
	before: z.string().regex(/^[1-9]\d{0,9}$/).pipe(z.coerce.number<string>().int().max(2147483647)).optional(),
});

const strings = z.array(z.string());
const edges = z.array(z.tuple([z.string(), z.string()]));
export const ruleDiff = z.object({
	removed: strings, added: strings, changed: strings,
	addedDependencies: edges, removedDependencies: edges,
	checksChanged: z.boolean(), policyChanged: z.boolean(),
	goalChanged: z.boolean(), exceptionsChanged: z.boolean(),
	minutesBefore: z.number(), minutesAfter: z.number(),
});
export const ruleHistoryRow = z.object({
	version, status: z.enum(["active", "draft", "superseded", "default"]),
	rule: ruleSchema, diff: ruleDiff,
	createdAt: z.iso.datetime().nullable(),
	baseVersion: version.optional(),
	restoredFrom: version.optional(),
	proposalId: id.optional(),
	reason: z.string().optional(),
});
export const ruleHistory = z.object({
	activeVersion: version,
	active: ruleSchema,
	initial: ruleHistoryRow,
	items: z.array(ruleHistoryRow),
	nextBefore: version.nullable(),
});
export type RuleHistory = z.infer<typeof ruleHistory>;
export const verificationMetrics = z.object({
	total: z.int(), ok: z.int(), misplace: z.int(), misreject: z.int(),
	needs_evidence: z.int(), decided: z.int(),
	automaticCoverage: z.number(), accuracy: z.number().nullable(),
});
export const ruleIssues = z.enum([
	"DUPLICATE_STEP", "UNKNOWN_STEP", "CYCLE", "MISSING_INPUT", "PROTECTED_CONTROL",
	"NO_CASES", "FALSE_PASS", "FALSE_REJECT", "MISSING_EVIDENCE", "MISSING_CHECK",
	"NO_WORKFLOW", "MISSING_OBSERVATION", "CONTROL_ORDER",
]);
export type RuleIssue = z.infer<typeof ruleIssues>;
export const ruleReview = z.object({
	suite: z.enum(["equipment", "homework", "unavailable"]),
	verification: verificationMetrics,
	issues: z.array(ruleIssues),
	pair: z.object({
		normal: z.string(), abnormal: z.string(), hidden: strings, nextCheck: z.string(),
	}).nullable(),
	examples: z.array(z.object({
		id: z.string(), expected: z.enum(["pass", "fail"]),
		actual: z.enum(["pass", "fail", "needs_evidence"]),
	})),
});
export type RuleReview = z.infer<typeof ruleReview>;
const assignment = z.object({
	task: z.string(), member: z.string(), step: z.string(),
	start: z.number(), end: z.number(), wait: z.number(),
});
const side = z.object({
	review: ruleReview,
	personMinutes: z.number().nullable(),
	elapsed: z.number().nullable(),
	operations: z.number(),
	overdue: strings, unstaffed: strings,
	members: z.array(z.object({
		id: z.string(), role: z.string(), budget: z.number(), minutes: z.number().nullable(),
		tasks: z.int(), potentialPoints: z.int().nullable(),
	})),
	schedule: z.array(assignment),
});
export const twinReport = z.object({
	model: z.literal("relay-v1"),
	template: id,
	baseVersion: version,
	plan: twinPlan,
	targetItems: strings,
	before: side, after: side,
	diff: ruleDiff,
	taskConflict: z.boolean(),
	netMinutes: z.number().nullable(),
	roles: z.array(z.object({ role: z.string(), original: z.number(), revised: z.number(), delta: z.number() })),
	points: z.object({
		duty: z.int(), improvement: z.int(), verification: z.int(), public: z.int(),
		blocked: strings,
	}),
});
export type TwinReport = z.infer<typeof twinReport>;
export const twinInputs: Record<string, z.ZodType> = {
	"classes/{id}/twin": twinInput,
	"classes/{id}/rules/rollback": rollbackInput,
};
export const twinResponses: Record<string, z.ZodType> = {
	"post classes/{id}/twin": twinReport,
	"get classes/{id}/rules/history": ruleHistory,
  "post classes/{id}/rules/rollback": z.object({ id, version, restoredFrom: version, status: z.enum(["active", "superseded"]) }),
};
export const twinQueries: Record<string, string[]> = {
	"classes/{id}/rules/history": ["template!", "before"],
};
export const twinGets = ["classes/{id}/rules/history"];
