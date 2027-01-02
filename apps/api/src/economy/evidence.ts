import type {
	ImprovementProposal,
	TrialRun,
	EconomyRecord,
} from "@prisma/client";
import { hash, check, type Tx } from "../core.js";
import * as c from "../../../../packages/contracts/src/economy.js";
import type { Nodes } from "../../../../packages/contracts/src/economy-engine.js";
import { personMinutes, type Effort } from "../relay/benefit.js";

export function dependencies(p: ImprovementProposal, trials: TrialRun[]) {
	return [
		{
			id: p.id,
			revision: p.originalVersion,
			field: "proposal.candidate",
			digest: hash([p.originalVersion, p.candidate, p.diff, p.expectedBenefit]),
		},
		...trials.map((t) => ({
			id: t.id,
			revision: t.revision,
			field: "trial.evidence",
			digest: hash([t.evidence, t.memberIds, t.groupLabel, t.independent]),
		})),
	];
}
export function snapshot(r: EconomyRecord) {
	const { nodes, ...rest } = r.snapshot as unknown as {
		nodes: Nodes;
	} & c.RecordView;
	return { nodes, view: c.record.parse(rest) };
}
export function latest(tx: Tx, classId: string, proposalId: string) {
	return tx.economyRecord.findFirst({
		where: { classId, proposalId },
		orderBy: { revision: "desc" },
	});
}
export function requireCurrent(
	r: EconomyRecord | null,
	p: ImprovementProposal,
	trials: TrialRun[],
	roles: Map<string, string>,
) {
	check(
		r && r.schoolId === p.schoolId && r.proposalId === p.id,
		409,
		"ECONOMY_REQUIRED",
	);
	const { view } = snapshot(r);
	check(
		hash(view.dependencies) === hash(dependencies(p, trials)),
		409,
		"STALE_EVIDENCE",
	);
	check(
		view.confirmed &&
			view.scenario.origin === "trial" &&
			!view.report.blocked.length &&
			view.report.net !== null &&
			view.report.net > 0,
		409,
		"ECONOMY_UNCONFIRMED",
	);
	validateSources(view.scenario, trials, roles, true);
	return { recordId: r.id, digest: view.digest, revision: r.revision };
}
export function trialSeconds(t: TrialRun) {
	const data = t.evidence as { efforts: Effort[]; original: Effort[] };
	return {
		original: Math.round(personMinutes(data.original ?? []).total * 60),
		revised: Math.round(personMinutes(data.efforts ?? []).total * 60),
	};
}
export function validateSources(
	s: c.Scenario,
	trials: TrialRun[],
	roles: Map<string, string>,
	correcting: boolean,
) {
	check(s.origin === "trial", 422, "MEASUREMENTS_ONLY");
	for (const side of [s.baseline, s.candidate]) {
		check(side.runs.length === trials.length, 422, "TRIAL_SCOPE");
		for (const t of trials) {
			const run = side.runs.find((x) => x.trialId === t.id);
			check(run, 422, "TRIAL_SCOPE");
			const ids = t.memberIds as string[];
			check(
				ids.every((m) => run.rows.some((r) => r.person === m)) &&
					run.rows.every(
						(r) => ids.includes(r.person) && roles.get(r.person) === r.role,
					),
				422,
				"PARTICIPANTS",
			);
			check(
				run.rows.some((x) => x.kind !== "wait" && x.kind !== "setup"),
				422,
				"MISSING_EVIDENCE",
			);
			if (side === s.baseline)
				check(
					run.rows.every((r) => r.kind !== "setup"),
					422,
				);
			const setup = run.rows.filter((r) => r.kind === "setup");
			check(
				!setup.some((r) =>
					run.rows.some(
						(x) =>
							x !== r &&
							x.person === r.person &&
							x.end > r.start &&
							x.start < r.end,
					),
				),
				422,
				"OVERLAPPING_SETUP",
			);
			if (!correcting) {
				const seconds = trialSeconds(t);
				const actual = personMinutes(
					run.rows
						.filter((r) => r.kind !== "setup" && r.kind !== "wait")
						.map((r) => ({ ...r, start: r.start * 1000, end: r.end * 1000 })),
				).total;
				check(
					Math.round(actual * 60) ===
						(side === s.baseline ? seconds.original : seconds.revised),
					409,
					"SOURCE_TIME_MISMATCH",
				);
			}
		}
	}
}
