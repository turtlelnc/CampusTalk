import type { User } from "@prisma/client";
import { z } from "zod";
import * as c from "../../../../packages/contracts/src/economy.js";
import {
	evaluate,
	compare,
} from "../../../../packages/contracts/src/economy-engine.js";
import { id } from "../shared.js";
import { db, check, audit, json, hash, Failure, type Tx } from "../core.js";
import {
	writeClass,
	isTeacherRole,
	creation,
	membership,
} from "../relay/access.js";
import { assertProposalEligible } from "../relay/proposals.js";
import {
	latest,
	dependencies,
	snapshot,
	trialSeconds,
	validateSources,
} from "./evidence.js";
import { rank } from "./rank.js";

async function staff(tx: Tx, user: User, classId: string) {
	check(
		["SCHOOL_ADMIN", "TEACHER"].includes(user.role) &&
			isTeacherRole((await membership(user, classId, tx)).role),
		403,
	);
}

export async function record(user: User, classId: string, raw: unknown) {
	const input = c.command.parse(raw);
	return writeClass(user, classId, async (tx, actor) => {
		check(isTeacherRole(actor.role), 403);
		const p = await tx.improvementProposal.findFirst({
			where: { classId, schoolId: user.schoolId, id: input.proposalId },
		});
		check(p?.id === input.proposalId, 404);
		const req = await creation(tx, user, classId, "economy", input);
		if (req.replay)
			return snapshot(
				await tx.economyRecord.findFirstOrThrow({
					where: { id: req.id, classId, proposalId: p.id },
				}),
			).view;
		const prior = await latest(tx, classId, p.id);
		check(
			input.expected_revision === (prior?.revision ?? 0),
			409,
			"STALE_EVIDENCE",
		);
		check(
			["trial", "pending_settlement", "adopted"].includes(p.status),
			409,
			"NOT_IN_TRIAL",
		);
		const { trials, roster } = await assertProposalEligible(
			tx,
			user,
			classId,
			p,
			p.status === "adopted" ? "adopted" : "pending",
			"observe",
		);
		const prev = prior ? snapshot(prior) : undefined;
		const refs = dependencies(p, trials);
		const confirming = input.action.kind === "confirm";
		if (input.action.kind === "confirm") {
			check(
				prev &&
					!prev.view.confirmed &&
					prev.view.digest === input.action.digest &&
					hash(prev.view.dependencies) === hash(refs),
				409,
				"STALE_EVIDENCE",
			);
		}
		const s =
			input.action.kind === "observe"
				? input.action.scenario
				: prev?.view.scenario;
		check(s, 409);

		validateSources(
			s,
			trials,
			new Map(roster.map((m) => [m.id, m.role])),
			!!prev && hash(prev.view.dependencies) === hash(refs),
		);
		const { report, nodes, recomputed } = evaluate(s, prev?.nodes);
		if (confirming) check(!report.blocked.length, 409, report.blocked[0]);
		const revision = input.expected_revision + 1;
		const digest = hash([classId, p.id, revision, refs, s, confirming]);
		const createdAt = new Date();
		const view = c.record.parse({
			revision,
			digest,
			id: req.id,
			created: createdAt.toISOString(),
			reason: input.reason,
			confirmed: confirming,
			dependencies: refs,
			scenario: s,
			report,
			recomputed,
		});
		await tx.economyRecord.create({
			data: {
				id: req.id,
				schoolId: user.schoolId,
				classId,
				ownerId: user.id,
				proposalId: p.id,
				stream: "proposal/" + p.id,
				revision,
				snapshot: json({ ...view, nodes }),
				createdAt,
			},
		});
		await audit(
			tx,
			user.id,
			p.id,
			confirming ? "economy.confirmed" : "economy.observed",
			{
				classId,
				revision,
				digest,
				prior: prior?.id,
				recordId: req.id,
				recomputed,
			},
		);
		if (prior && !confirming) {
			const awards = await tx.pointLedger.findMany({
				where: {
					classId,
					proposalId: p.id,
					kind: "improvement",
					status: "approved",
					reversedBy: null,
					reversingOf: null,
				},
				select: { id: true },
			});
			for (const award of awards)
				await audit(tx, user.id, award.id, "economy.review_required", {
					classId,
					recordId: req.id,
				});
		}
		return view;
	});
}
export async function history(user: User, classId: string, raw: unknown) {
	const { proposalId, before } = z
		.strictObject({
			proposalId: id,
			before: z.coerce.number().int().positive().optional(),
		})
		.parse(raw);
	await staff(db, user, classId);
	const rows = await db.economyRecord.findMany({
		where: {
			schoolId: user.schoolId,
			classId,
			proposalId,
			revision: { lt: before },
		},
		orderBy: { revision: "desc" },
		take: 6,
	});
	return {
		items: rows.slice(0, 5).map((r) => snapshot(r).view),
		next: rows.length > 5 ? rows[4].revision : null,
	};
}

export async function experiment(user: User, classId: string, raw: unknown) {
	const data = c.experiment.parse(raw);
	return writeClass(user, classId, async (tx, actor) => {
		check(isTeacherRole(actor.role), 403);
		const req = await creation(tx, user, classId, "experiment", data);
		if (!req.replay) {
			await tx.economyRecord.create({
				data: {
					id: req.id,
					classId,
					schoolId: user.schoolId,
					ownerId: user.id,
					stream: "study/" + req.id,
					revision: 1,
					snapshot: json(data),
				},
			});
			await audit(tx, user.id, req.id, "economy.experiment", {
				classId,
				synthetic: data.synthetic,
			});
		}
		return { id: req.id };
	});
}
export async function exportStudies(user: User, classId: string) {
	await staff(db, user, classId);
	const rows = await db.economyRecord.findMany({
		where: { classId, schoolId: user.schoolId, proposalId: null },
		orderBy: [{ createdAt: "desc" }, { id: "desc" }],
		take: 201,
	});
	await audit(db, user.id, classId, "economy.export", {
		count: Math.min(rows.length, 200),
	});
	return {
		items: rows.slice(0, 200).map((r) => ({
			id: r.id,
			created: r.createdAt.toISOString(),
			data: c.experiment.parse(r.snapshot),
		})),
		truncated: rows.length > 200,
	};
}
export async function simulateCosts(user: User, classId: string, raw: unknown) {
	await staff(db, user, classId);
	const data = c.compareInput.parse(raw);
	check(
		data.scenarios.every((x) => x.origin !== "trial"),
		422,
		"MEASUREMENTS_ONLY",
	);
	return compare(data);
}
export async function overview(
	user: User,
	classId: string,
	raw: unknown,
	only?: string,
) {
	const { priority = "labor", period = "all" } = c.filters.parse(raw);
	return db.$transaction(
		async (tx) => {
			await staff(tx, user, classId);
			const scope = { classId, schoolId: user.schoolId };
			const since =
				period === "all"
					? undefined
					: new Date(Date.now() - (period === "week" ? 7 : 30) * 86400000);
			const proposals = await tx.improvementProposal.findMany({
				where: {
					...scope,
					id: only,
					...(since
						? {
								OR: [
									{ updatedAt: { gte: since } },
									{ economyRecords: { some: { createdAt: { gte: since } } } },
								],
							}
						: {}),
				},
				orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
				take: 25,
				include: {
					trials: {
						where: { status: "completed", classId },
						orderBy: { version: "asc" },
						take: 25,
					},
					economyRecords: { take: 1, orderBy: { revision: "desc" } },
				},
			});
			if (only) check(proposals[0]?.id === only, 404);
			const roster = await tx.classMember.findMany({
				where: { classId },
				select: { id: true, label: true, role: true },
			});
			const names = new Map(roster.map((m) => [m.id, m]));
			const ledger = await tx.pointLedger.findMany({
				where: {
					...scope,
					proposalId: { in: proposals.map((p) => p.id) },
					kind: "improvement",
					reversingOf: null,
					reversedBy: null,
				},
				select: { id: true, proposalId: true, status: true, evidence: true },
			});
			const plans: c.Plan[] = [];
			for (const p of proposals.slice(0, 24)) {
				const row = p.economyRecords[0],
					current = row ? snapshot(row).view : null;
				const diff = p.diff as {
					review?: { verification?: unknown };
					twin?: { netMinutes?: number };
				};
				const refs = dependencies(p, p.trials);
				const trials = p.trials.map((t, i) => ({
					id: t.id,
					version: t.version,
					group: t.groupLabel,
					evidence: refs[i + 1],
					...trialSeconds(t),
					members: (t.memberIds as string[]).map((id) => ({
						id,
						role: names.get(id)?.role ?? "",
						name: names.get(id)?.label || id,
					})),
				}));
				let blocker: string | null = null;
				if (!["trial", "pending_settlement", "adopted"].includes(p.status))
					blocker = "NOT_IN_TRIAL";
				else if (p.trials.length < 2) blocker = "INSUFFICIENT_TRIALS";
				else
					try {
						await assertProposalEligible(
							tx,
							user,
							classId,
							p,
							p.status === "adopted" ? "adopted" : "pending",
						);
					} catch (error) {
						if (!(error instanceof Failure)) throw error;
						blocker = error.code;
					}
				const entries = ledger.filter((e) => e.proposalId === p.id);
				const verified = !blocker && p.status === "adopted";
				const estimate = diff.twin?.netMinutes;
				plans.push(
					c.plan.parse({
						id: p.id,
						title: p.title,
						template: p.template,
						version: p.originalVersion,
						status: p.status,
						revision: p.revision,
						checks: diff.review?.verification ?? null,
						trials,
						current,
						blocker,
						verified,
						estimated:
							typeof estimate === "number" ? Math.round(estimate * 60) : null,
						review: entries
							.filter(
								(e) =>
									e.status === "approved" &&
									(!verified ||
										current?.digest !==
											(e.evidence as { digest?: string })?.digest),
							)
							.map((e) => e.id),
						pending: entries
							.filter((e) => e.status === "pending")
							.map((e) => e.id),
					}),
				);
			}
			const tasks = await tx.relayTask.findMany({
				where: { ...scope, createdAt: { gte: since } },
				orderBy: [{ createdAt: "desc" }, { id: "asc" }],
				take: 201,
				select: {
					id: true,
					template: true,
					status: true,
					revision: true,
					events: {
						select: { type: true },
						orderBy: { seq: "desc" },
						take: 100,
					},
				},
			});
			const sum = (x: (number | null)[]) =>
				x.some((n) => n !== null)
					? x.reduce<number>((a, n) => a + (n ?? 0), 0)
					: null;
			return c.dashboard.parse({
				plans,
				opportunities: rank(tasks.slice(0, 200), plans, priority),
				truncated:
					tasks.length > 200 ||
					proposals.length > 24 ||
					tasks.some((t) => t.events.length === 100),
				verified: sum(
					plans
						.filter((p) => p.verified)
						.map((p) => p.current?.report.net ?? null),
				),
				estimated: sum(
					plans
						.filter(
							(p) =>
								!p.verified && !["superseded", "rejected"].includes(p.status),
						)
						.map((p) => p.estimated),
				),
			});
		},
		{ timeout: 12000 },
	);
}
