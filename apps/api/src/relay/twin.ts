import type { User } from "@prisma/client";
import { db, check } from "../core.js";
import { creation, membership, isTeacherRole, writeClass } from "./access.js";
import { appendVersion, currentRule, previousRule, origin, storedRule, templateById } from "./governance-store.js";
import { diffRules, reviewRule, structure } from "./governance.js";
import { simulate } from "./twin-engine.js";
import {
	historyQuery, rollbackInput, ruleHistory, twinInput, twinReport,
} from "../../../../packages/contracts/src/twin.js";

export async function twin(user: User, classId: string, input: unknown) {
	const body = twinInput.parse(input);
	check(body.candidate.template === body.template, 422);
	const baseline = await db.$transaction(async (tx) => {
		const actor = await membership(user, classId, tx);
		const current = await currentRule(tx, classId, body.template);
		check(current.version === body.expected_version, 409, "RULE_CHANGED");
		if (body.replay_version === undefined || body.replay_version === current.version)
			return { version: current.version, rule: current.rule };
		check(isTeacherRole(actor.role), 403);
		return {
			version: body.replay_version,
			rule: await previousRule(tx, classId, body.template, body.replay_version),
		};
	});
	// The transaction only reads the authorized baseline. No task, ledger,
	// proposal, audit or personal data is written by a simulation.
	return twinReport.parse(simulate(
		baseline.rule, baseline.version, body.candidate, body.plan, body.targetItems,
	));
}

export async function history(user: User, classId: string, query: unknown) {
	const { template, before } = historyQuery.parse(query);
	return db.$transaction(async (tx) => {
		const actor = await membership(user, classId, tx);
		check(isTeacherRole(actor.role), 403);
		const active = await currentRule(tx, classId, template);
		const initial = templateById(template).defaultRule;
		const rows = await tx.workflowRule.findMany({
			where: { classId, template, ...(before ? {version: {lt: before}} : {}) },
			orderBy: { version: "desc" }, take: 21,
		});
		return ruleHistory.parse({
			activeVersion: active.version, active: active.rule,
			initial: {
				version: 0, status: "default", rule: initial, createdAt: null, diff: diffRules(active.rule, initial),
			},
			items: rows.slice(0,20).map((row) => {
				const rule = storedRule(row.body);
				return {
					version: row.version, status: row.status, rule, createdAt: row.createdAt.toISOString(),
					diff: diffRules(active.rule, rule), ...origin(row),
				};
			}),
			nextBefore: rows.length > 20 ? rows[19].version : null,
		});
	});
}

export async function rollback(user: User, classId: string, input: unknown) {
	const body = rollbackInput.parse(input);
	return writeClass(user, classId, async (tx, actor) => {
		check(isTeacherRole(actor.role), 403);
		const request = await creation(tx, user, classId, "rule-rollback", body);
		if (request.replay) {
			const prior = await tx.workflowRule.findFirstOrThrow({where:{id:request.id, classId}});
			return { id: prior.id, version: prior.version, restoredFrom: body.target_version, status: prior.status };
		}
		const active = await currentRule(tx, classId, body.template);
		check(active.version === body.expected_version, 409, "RULE_CHANGED");
		check(body.target_version < active.version, 409, "VERSION_NOT_RESTORABLE");
		const rule = await previousRule(tx, classId, body.template, body.target_version);
		// Restoring the template baseline (version 0) is an explicit product
		// exception; any stored historical version must still pass today's gates.
		if (body.target_version > 0) {
			if (rule.template === "equipment-return")
				check(!reviewRule(rule, active.rule).issues.length, 409, "UNSAFE_RULE");
			else {
				const { issues } = structure(rule, active.rule);
				check(!issues.size, 409, "INVALID_DEPENDENCIES");
			}
		}
		const row = await appendVersion(tx, user, classId, active.saved, rule, {
			id: request.id, rollback: { version: body.target_version, reason: body.reason },
		});
		return {id:row.id, version:row.version, restoredFrom:body.target_version, status:row.status};
	});
}
