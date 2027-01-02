import type { TwinPlan, TwinReport } from "../../../../packages/contracts/src/twin.js";
import { netBenefit, type Effort } from "./benefit.js";
import { targetIds } from "./cases.js";
import { diffRules, ordered, reviewRule } from "./governance.js";
import { defaultConfig, settlementChecks } from "./points.js";
import { ruleCost, type Rule } from "./rule.js";

type Side = TwinReport["after"];
function schedule(
	rule: Rule, plan: TwinPlan, tasks: string[] | null, dutyPoints: number, review: Side["review"],
): { side: Side; efforts: Effort[] } {
	const roster = plan.members.map((m, index) => ({
		...m, id: "M" + (index + 1), free: 0, minutes: 0, tasks: new Set<string>(),
	}));
	const unstaffed = [...new Set(rule.steps.map((step) => step.role))]
		.filter((role) => !roster.some((m) => m.role === role));
	const steps = ordered(rule.steps.map((s) => s.id), rule.dependencies);
	const canSchedule = tasks && steps?.length && !unstaffed.length && !review.issues.includes("DUPLICATE_STEP");
	const schedule: Side["schedule"] = [];
	const overdue: string[] = [];
	const efforts: Effort[] = [];
	const finished = new Map<string, number>();
	if (canSchedule && tasks && steps) {
		// Stable, conservative list schedule. Reserve each task in dependency
		// order. An already reserved member cannot work on two steps at once.
		for (const task of tasks) {
			const spec = plan.tasks[Number(task.slice(1)) - 1];
			const release = Math.max(spec.start, finished.get("T" + spec.after) ?? 0);
			const done = new Map<string, number>();
			for (const id of steps) {
				const step = rule.steps.find((s) => s.id === id)!;
				const ready = Math.max(release, ...rule.dependencies.filter(([, to]) => to === id)
					.map(([from]) => done.get(from) ?? release));
				const [worker] = roster.filter((m) => m.role === step.role)
					.sort((a, b) => Math.max(a.free, ready) - Math.max(b.free, ready) ||
						Number(b.tasks.has(task)) - Number(a.tasks.has(task)) || a.minutes - b.minutes);
				const start = Math.max(ready, worker.free);
				const end = start + step.manualMinutes;
				worker.free = end;
				worker.minutes += step.manualMinutes;
				worker.tasks.add(task);
				done.set(id, end);
				schedule.push({ task, member: worker.id, step: id, start, end, wait: start - ready });
				efforts.push({ person: worker.id, role: worker.role, start: start * 60000, end: end * 60000 });
			}
			const completion = Math.max(...done.values());
			finished.set(task, completion);
			if (completion > spec.deadline) overdue.push(task);
		}
	}
	const side: Side = {
		review, schedule, overdue, unstaffed,
		elapsed: canSchedule ? Math.max(...finished.values()) - Math.min(...plan.tasks.map((t) => t.start)) : null,
		personMinutes: canSchedule ? roster.reduce((sum, m) => sum + m.minutes, 0) : null,
		operations: ruleCost(rule).operations * plan.tasks.length,
		members: roster.map(({ role, id, minutes, budget, tasks }) => ({
			role, id, budget, minutes: canSchedule ? minutes : null, tasks: tasks.size,
			// Conditional on completion and staff review, once per person/task,
			// even if the same member performs multiple steps of that duty.
			potentialPoints: canSchedule ? tasks.size * dutyPoints : null,
		})),
	};
	return {side, efforts};
}

export function simulate(
	base: Rule, baseVersion: number, candidate: Rule, plan: TwinPlan, targets?: string[],
): TwinReport {
	const targetItems = base.template === "equipment-return" ?
		(targets?.length ? targets : targetIds()) : [];
	const tasks = ordered(
		plan.tasks.map((_, i) => "T" + (i + 1)),
		plan.tasks.flatMap((t,i): [string,string][] => t.after ? [["T" + t.after, "T" + (i + 1)]] : []),
	);
	const before = schedule(base, plan, tasks, defaultConfig.duty.points, reviewRule(base, base, targetItems));
	const after = schedule(candidate, plan, tasks, plan.dutyPoints, reviewRule(candidate, base, targetItems));
	const benefit = netBenefit([{
		original: before.efforts,
		revised: after.efforts,
		oneTime: [{ person: "setup", start: 0, end: plan.setupMinutes * 60000 }],
	}]);
	const comparable = before.efforts.length && after.efforts.length && benefit.status === "complete";
	const evidence = {
		proposerIds: [], trialGroupIds: [], verificationTrialIds: [], verificationRef: "",
	};
	const blocked = [
		...settlementChecks("improvement", evidence), ...settlementChecks("verification", evidence),
	].flatMap((c) => c.blocked && c.code ? [c.code] : []);
	return {
		model: "relay-v1", template: base.template, baseVersion, plan, targetItems,
		before: before.side, after: after.side, diff: diffRules(base, candidate),
		taskConflict: !tasks,
		netMinutes: comparable ? benefit.netMinutes : null,
		roles: comparable ? benefit.roleBurden : [],
		points: {
			duty: defaultConfig.duty.points, improvement: defaultConfig.improvement.points,
			verification: defaultConfig.verification.points, public: defaultConfig.public.points,
			blocked,
		},
	};
}
