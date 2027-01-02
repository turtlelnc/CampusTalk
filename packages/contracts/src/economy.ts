import { z } from "zod";
import { id, label, rev } from "./index.js";
const o = z.strictObject;
const seconds = z.int().min(0).max(604800);
const money = z.int().min(0).max(1_000_000_000).nullable();
export const kinds = [
	"work",
	"communication",
	"wait",
	"supervision",
	"rework",
	"setup",
	"other",
] as const;
export const activity = o({
	person: id,
	role: label,
	step: label,
	kind: z.enum(kinds),
	start: seconds,
	end: seconds,
}).refine((a) => a.end > a.start, "End must follow start");
export const run = o({ trialId: id, rows: z.array(activity).min(1).max(80) });
export const side = o({
	scope: label,
	standard: label,
	weeks: z.int().min(1).max(52),
	quality: z.int().min(0).max(100).nullable(),
	risk: z.int().min(0).max(100).nullable(),
	modelCents: money,
	serverCents: money,
	runs: z.array(run).min(1).max(24),
});
export const scenario = o({
	title: label,
	goal: label,
	assumption: label,
	origin: z.enum(["simulation", "estimate", "trial"]),
	baseline: side,
	candidate: side,
	maxIncrease: seconds,
	hourlyValueCents: money,
	expectedSeconds: z.int().min(-1e9).max(1e9).nullable(),
	source: label,
});
export type Scenario = z.infer<typeof scenario>;
export const compareInput = o({ scenarios: z.array(scenario).min(1).max(12) });
export const command = o({
	proposalId: id,
	client_request_id: id,
	expected_revision: z.int().nonnegative(),
	reason: label,
	action: z.discriminatedUnion("kind", [
		o({ kind: z.literal("observe"), scenario }),
		o({
			kind: z.literal("confirm"),
			digest: id,
			completeLabor: z.literal(true),
		}),
	]),
});
export const experiment = o({
	client_request_id: id,
	group: z.enum(["A", "B", "C", "D"]),
	task: label,
	scope: label,
	standard: label,
	people: z.int().min(1).max(500),
	start: z.iso.datetime(),
	end: z.iso.datetime(),
	personSeconds: z.int().min(0).max(1e9),
	operations: z.int().min(0).max(100000),
	rework: z.int().min(0).max(10000),
	quality: label,
	completed: z.boolean(),
	ai: z.boolean(),
	modelCents: money,
	feedback: z.string().trim().max(500),
	source: label,
	synthetic: z.boolean(),
}).refine(
	(x) =>
		Date.parse(x.end) > Date.parse(x.start) &&
		x.personSeconds * 1000 <=
			(Date.parse(x.end) - Date.parse(x.start)) * x.people,
);
export const priority = z.enum([
	"potential",
	"labor",
	"rework",
	"supervision",
	"handover",
	"missing",
	"frequency",
]);
export const filters = o({
	priority: priority.optional(),
	period: z.enum(["week", "month", "all"]).optional(),
});
export const query = o({
	classId: id,
	proposalId: id.optional(),
	...filters.shape,
});
const change = o({
	key: z.string(),
	before: z.number(),
	after: z.number(),
	delta: z.number(),
});
const cost = o({
	seconds: z.number(),
	elapsed: z.number(),
	wait: z.number(),
	rework: z.number(),
	supervision: z.number(),
	communication: z.number(),
	setup: z.number(),
	other: z.number(),
	overlap: z.number(),
	perTask: z.number(),
	weekly: z.number(),
	perPerson: z.array(change.pick({ key: true, after: true })),
	perRole: z.array(change.pick({ key: true, after: true })),
});
const optional = z.number().nullable();
export const analysis = o({
	title: z.string(),
	origin: scenario.shape.origin,
	baseline: cost,
	candidate: cost,
	net: optional,
	rate: optional,
	paybackTasks: optional,
	valueCents: optional,
	cashDeltaCents: optional,
	people: z.array(change),
	roles: z.array(change),
	peak: optional,
	increase: optional,
	spread: optional,
	quality: optional,
	risk: optional,
	blocked: z.array(z.string()),
	completeness: z.number(),
	dominatedBy: z.array(z.string()),
	frontier: z.boolean(),
	range: z.tuple([z.number(), z.number()]).nullable(),
	tradeoffs: z.array(z.string()),
});
export type Analysis = z.infer<typeof analysis>;
export const comparison = o({ results: z.array(analysis) });
export const evidence = o({
	id,
	revision: z.int().nonnegative(),
	field: z.string(),
	digest: id,
});
const line = o({
	id,
	version: rev,
	group: z.string(),
	members: z.array(o({ id, role: z.string(), name: z.string() })),
	original: z.number(),
	revised: z.number(),
	evidence,
});
export const record = o({
	revision: rev,
	id,
	created: z.string(),
	reason: z.string(),
	digest: id,
	confirmed: z.boolean(),
	dependencies: z.array(evidence),
	scenario,
	report: analysis,
	recomputed: z.number(),
});
export type RecordView = z.infer<typeof record>;
export const plan = o({
	id,
	title: z.string(),
	template: z.string(),
	version: z.int(),
	status: z.string(),
	trials: z.array(line),
	revision: rev,
	checks: z
		.object({
			total: z.number(),
			misplace: z.number(),
			misreject: z.number(),
			needs_evidence: z.number(),
		})
		.nullable(),
	current: record.nullable(),
	blocker: z.string().nullable(),
	verified: z.boolean(),
	review: z.array(id),
	pending: z.array(id),
	estimated: optional,
});
export type Plan = z.infer<typeof plan>;
export const opportunity = o({
	template: z.string(),
	count: z.number(),
	labor: optional,
	rework: z.number(),
	supervision: optional,
	handover: z.number(),
	missing: z.number(),
	open: z.number(),
	steps: z.array(z.string()),
	refs: z.array(id),
	potential: optional,
	setup: optional,
	risk: optional,
});
export const dashboard = o({
	plans: z.array(plan),
	opportunities: z.array(opportunity),
	truncated: z.boolean(),
	verified: optional,
	estimated: optional,
});
export const history = o({ items: z.array(record), next: optional });
export const experiments = o({
	items: z.array(o({ id, created: z.string(), data: experiment })),
	truncated: z.boolean(),
});
const base = "classes/{id}/economy";
export const economyInputs = {
	[base + "/compare"]: compareInput,
	[base + "/records"]: command,
	[base + "/experiments"]: experiment,
};
export const economyResponses = {
	["get " + base]: dashboard,
	["get " + base + "/records"]: history,
	["post " + base + "/records"]: record,
	["post " + base + "/compare"]: comparison,
	["get " + base + "/experiments"]: experiments,
	["post " + base + "/experiments"]: o({ id }),
};
export const economyGets = [base, base + "/records", base + "/experiments"];
export const economyQueries = {
	[base]: ["priority", "period"],
	[base + "/records"]: ["proposalId!", "before"],
};
