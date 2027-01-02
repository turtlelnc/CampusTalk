import { type User } from "@prisma/client";
import { z } from "zod";
import { db, check, json, audit, type Tx } from "../core.js";
import { appendVersion, currentRule, templateById } from "./governance-store.js";
import { reviewRule, structure } from "./governance.js";
import { governedRule } from "../../../../packages/contracts/src/twin.js";
import { verificationAsync } from "./compute.js";
import { isTeacherRole, role, writeClass, creation } from "./access.js";
import * as c from "./contracts.js";

export { templateById };

export async function activeRule(user: User, classId: string, template: string) {
	await role(user, classId);
	const { saved, version, rule } = await currentRule(db, classId, template);
	return { saved: !!saved, rule, id: saved?.id ?? "", version, title: rule.title };
}

export async function saveRule(user: User, classId: string, input: unknown) {
	const body = c.ruleSave.parse(input);
	const rule = governedRule.parse(body.rule);
	check(rule.template === body.template, 422);
	return writeClass(user, classId, async (tx, actor) => {
		check(isTeacherRole(actor.role), 403);
		const request = await creation(tx, user, classId, "rule-save", body);
		if (request.replay)
			return tx.workflowRule.findFirstOrThrow({ where: { id: request.id, classId } });
		const current = await currentRule(tx, classId, body.template);
		if (body.expected_version !== undefined)
			check(current.version === body.expected_version, 409, "RULE_CHANGED");
		// Keep v1's teacher-managed legacy imports. Equipment activation must
		// pass the same complete scenario suite as an adopted proposal.
		if (body.status !== "draft") {
			if (rule.template === "equipment-return")
				check(!reviewRule(rule, current.rule).issues.length, 409, "UNSAFE_RULE");
			else if (rule.steps.length || rule.dependencies.length)
				check(!structure(rule, current.rule).issues.size, 409, "INVALID_DEPENDENCIES");
		}
		return appendVersion(tx, user, classId, current.saved, rule, {
			id: request.id, draft: body.status === "draft",
		});
	});
}

export { templateList, demoOverview } from "./verification.js";
export async function runVerification(_user: User, input: unknown) {
	return verificationAsync(input);
}

export async function saveCounterExample(user: User, input: unknown) {
	const body = c.counterExampleInput.parse(input);
	templateById(body.template);
	const insert = (tx: Tx) =>
		tx.counterExample.create({
			data: {
				classId: body.classId ?? null,
				template: body.template,
				version: body.version ?? 1,
				title: body.title,
				spec: json(body.spec),
				expected: body.expected,
				source: body.source ?? "reported",
				confirmedBy: user.id,
			},
		});
	if (body.classId)
		return writeClass(user, body.classId, async (tx, actor) => {
			check(isTeacherRole(actor.role), 403, "TEACHER_REQUIRED");
			const sample = await insert(tx);
			await audit(tx, user.id, sample.id, "relay.example.class", { classId: body.classId });
			return sample;
		});
	check(["TEACHER", "SCHOOL_ADMIN", "SYSTEM_ADMIN"].includes(user.role), 403, "TEACHER_REQUIRED");
	return db.$transaction(async (tx) => {
		const sample = await insert(tx);
		await audit(tx, user.id, sample.id, "relay.example.public", { template: body.template });
		return sample;
	});
}

export async function listCounterExamples(user: User, input: unknown) {
	const body = z
		.object({ template: z.string().max(64), classId: z.string().max(100).optional() })
		.parse(input);
	// 读取班级记录前必须通过班级成员（或同校管理员）校验；未指定班级时只返回公开样例。
	if (body.classId) await role(user, body.classId);
	const rows = await db.counterExample.findMany({
		where: {
			template: body.template,
			...(body.classId ? { OR: [{ classId: null }, { classId: body.classId }] } : { classId: null }),
		},
		orderBy: { createdAt: "desc" },
		take: 100,
	});
	return rows.map((r) => ({
		...r,
		confirmedBy: r.classId || r.confirmedBy === user.id ? r.confirmedBy : null,
		spec: r.spec as object,
		createdAt: r.createdAt.toISOString(),
	}));
}
