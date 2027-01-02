import { type User } from "@prisma/client";
import { z } from "zod";
import { db, check, json, audit, type Tx } from "../core.js";
import { templates } from "./templates.js";
import { verification } from "./verification.js";
import { isTeacherRole, role, writeClass } from "./access.js";
import * as c from "./contracts.js";

export function templateById(id: string) {
	const template = templates.find((t) => t.id === id);
	check(template, 422, "UNKNOWN_TEMPLATE");
	return template;
}

export async function activeRule(user: User, classId: string, template: string) {
	await role(user, classId);
	const saved = await db.workflowRule.findFirst({
		where: { classId, template, status: "active" },
		orderBy: { version: "desc" },
	});
	if (saved)
		return {
			saved: true,
			rule: c.ruleSchema.parse(saved.body),
			id: saved.id,
			version: saved.version,
			title: saved.title,
		};
	return {
		saved: false,
		rule: templateById(template).defaultRule,
		id: "",
		version: 0,
		title: templateById(template).defaultRule.title,
	};
}

export async function saveRule(user: User, classId: string, input: unknown) {
	const body = c.ruleSave.parse(input);
	const rule = c.ruleSchema.parse(body.rule);
	check(rule.template === body.template, 422);
	const status = body.status ?? "active";
	return writeClass(user, classId, async (tx, actor) => {
		check(isTeacherRole(actor.role), 403);
		templateById(body.template);
		// 只有新版本激活时才替换生效规则；保存草稿不得让当前规则失效或回退到默认规则。
		if (status === "active")
			await tx.workflowRule.updateMany({
				where: { classId, template: body.template, status: "active" },
				data: { status: "superseded" },
			});
		const latest = await tx.workflowRule.findFirst({
			where: { classId, template: body.template },
			orderBy: { version: "desc" },
		});
		const version = (latest?.version ?? 0) + 1;
		await audit(tx, user.id, classId, "relay.rule.saved", { template: body.template, version, status });
		return tx.workflowRule.create({
			data: {
				classId,
				template: body.template,
				version,
				title: rule.title,
				body: json(rule),
				status,
				createdBy: user.id,
			},
		});
	});
}

export { templateList, demoOverview } from "./verification.js";
export async function runVerification(_user: User, input: unknown) {
	return verification(input);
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
