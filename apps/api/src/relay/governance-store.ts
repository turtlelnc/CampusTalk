import type { User, WorkflowRule } from "@prisma/client";
import { z } from "zod";
import { check, audit, json, type Tx } from "../core.js";
import { governedRule } from "../../../../packages/contracts/src/twin.js";
import { id, ruleSchema } from "./contracts.js";
import type { Rule } from "./rule.js";
import { templates } from "./templates.js";

// v0.6 accepted stored rules without v0.7's tighter governance limits. Reads
// must keep those rows visible so upgrades do not strand an active rule;
// every new write still goes through governedRule in the callers.
export function storedRule(body: unknown): Rule {
	const strict = governedRule.safeParse(body);
	return strict.success ? strict.data : ruleSchema.parse(body);
}

export function templateById(name: string) {
	const template = templates.find((t) => t.id === name);
	check(template, 422, "UNKNOWN_TEMPLATE");
	return template;
}

export async function currentRule(tx: Tx, classId: string, template: string) {
	const initial = templateById(template).defaultRule;
	const saved = await tx.workflowRule.findFirst({
		where: { classId, template, status: "active" },
		orderBy: { version: "desc" },
	});
	return { saved, version: saved?.version ?? 0, rule: saved ? storedRule(saved.body) : initial };
}

export async function previousRule(tx: Tx, classId: string, template: string, version: number) {
	if (version === 0) return templateById(template).defaultRule;
	const row = await tx.workflowRule.findFirst({
		where: { classId, template, version, status: "superseded" },
	});
	check(row, 409, "VERSION_NOT_RESTORABLE");
	return storedRule(row.body);
}

// Only the server writes provenance, after stripping unknown rule properties.
// Older rows have no provenance. Rule readers continue to see a normal Rule.
const provenance = z.object({
	baseVersion: z.int().nonnegative(),
	proposalId: id.optional(),
	restoredFrom: z.int().nonnegative().optional(),
	reason: z.string().optional(),
});
export function origin(row: WorkflowRule) {
	const parsed = z.object({ governance: provenance }).safeParse(row.body);
	return parsed.success ? parsed.data.governance : undefined;
}

export async function appendVersion(
	tx: Tx, user: User, classId: string, old: WorkflowRule | null, rule: Rule,
	options: { id?: string; draft?: boolean; proposalId?: string; rollback?: { version: number; reason: string } },
) {
	const template = rule.template;
	const status = options.draft ? "draft" : "active";
	const latest = await tx.workflowRule.findFirst({
		where: { classId, template }, orderBy: { version: "desc" }, select: { version: true },
	});
	const version = (latest?.version ?? 0) + 1;
	if (status === "active" && old) {
		await tx.workflowRule.update({ where: { id: old.id }, data: { status: "superseded" } });
		const previous = origin(old)?.proposalId;
		if (previous) {
			const result = await tx.improvementProposal.updateMany({
				where: { id: previous, classId, template, status: "adopted" },
				data: { status: "superseded", revision: { increment: 1 } },
			});
			if (result.count) await audit(tx, user.id, previous, "relay.proposal.transition", {
				classId, from: "adopted", to: "superseded", version,
			});
		}
	}
	const governance = {
		baseVersion: old?.version ?? 0,
		proposalId: options.proposalId,
		restoredFrom: options.rollback?.version, reason: options.rollback?.reason,
	};
	const row = await tx.workflowRule.create({
		data: {
			id: options.id, classId, template, version, title: rule.title,
			body: json({ ...rule, governance }), status, createdBy: user.id,
		},
	});
	await audit(tx, user.id, row.id, options.rollback ? "relay.rule.rollback" : "relay.rule.saved", {
		classId, template, version, status, ...governance,
	});
	return row;
}
