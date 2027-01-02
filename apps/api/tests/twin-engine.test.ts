import { describe, expect, test } from "vitest";
import { governedRule, twinInput, twinReport, type TwinPlan } from "../../../packages/contracts/src/twin.js";
import { templates } from "../src/relay/templates.js";
import { diffRules, proposalRule, reviewRule } from "../src/relay/governance.js";
import { simulate } from "../src/relay/twin-engine.js";
import { binaryRule4, targetIds } from "../src/relay/cases.js";
import type { Rule } from "../src/relay/rule.js";

const equipment = templates.find((t) => t.id === "equipment-return")!;
const base = equipment.defaultRule;
const revised: Rule = proposalRule(base, {
	...base, policy: "scans+physical",
	steps: base.steps.filter((s) => s.id !== "copy"),
	checks: binaryRule4(targetIds()).checks,
});
const plan: TwinPlan = {
	members: equipment.roles.map((role) => ({ role, budget: 8 })),
	tasks: [{ start: 0, deadline: 15, after: 0 }, { start: 0, deadline: 20, after: 1 }],
	setupMinutes: 1, dutyPoints: 3,
};

describe("deterministic CampusTwin", () => {
	test("runs the Relay cases, role schedule, net benefit and conditional points on the same inputs", () => {
		expect(diffRules(base, base).changed).toEqual([]);
		expect(diffRules(base, governedRule.parse(base)).changed).toEqual([]);
		const scenario = structuredClone({base, revised, plan});
		const report = twinReport.parse(simulate(base, 0, revised, plan));
		expect(simulate(base, 0, revised, plan)).toEqual(report);
		expect({base, revised, plan}).toEqual(scenario);
		expect(report.before.review.verification).toMatchObject({ total: 181, misplace: 12 });
		expect(report.before.review.pair).toMatchObject({normal:"normal",abnormal:"post-scan-swap-A01"});
		expect(report.after.review.verification).toMatchObject({ total: 181, ok: 181 });
		expect(report.after.review.issues).toEqual([]);
		expect(report.diff.addedDependencies).toEqual([["scan", "count"]]);
		expect(report.after.personMinutes).toBe(22);
		expect(report.before.elapsed).toBe(28);
		expect(report.after.elapsed).toBe(22);
		expect(report.netMinutes).toBe(5);
		expect(report.after.overdue).toEqual(["T2"]);
		expect(report.roles.find((r) => r.role === "值日班长")?.delta).toBe(-6);
		expect(report.before.members[1].potentialPoints).toBe(4);
		expect(report.after.members[1]).toMatchObject({minutes:4,tasks:2,potentialPoints:6});
		expect(report.points.blocked).toEqual(["INSUFFICIENT_TRIALS","MISSING_EVIDENCE"]);
	});
	test("competing tasks wait for people, extra staff rotate and incomplete schedules have no savings", () => {
		const tasks = plan.tasks.map((t) => ({ ...t, after: 0 }));
		const shared = simulate(base, 0, revised, {...plan, tasks});
		expect(shared.after.schedule.some((s) => s.wait > 0)).toBe(true);
		expect(shared.after.elapsed).toBeLessThan(shared.after.personMinutes!);
		const members = [...plan.members, ...plan.members];
		const rotated = simulate(base, 0, revised, {...plan, tasks, members});
		expect(rotated.after.members.every((m) => m.tasks === 1)).toBe(true);
		expect(rotated.after.elapsed).toBe(11);
		const absent = simulate(base, 0, revised, {...plan, members:plan.members.slice(1)});
		expect(absent.after.unstaffed).toEqual(["值日组"]);
		expect(absent.netMinutes).toBeNull();
		expect(absent.after.members[0].potentialPoints).toBeNull();
		const cycle = simulate(base, 0, revised, {...plan, tasks:[{...tasks[0],after:2},plan.tasks[1]]});
		expect(cycle.taskConflict).toBe(true);
		expect(cycle.netMinutes).toBeNull();
	});
	test("unknown steps, control bypass, loops, unavailable observations and unproduced inputs are explicit", () => {
		const issue = (changes:Partial<Rule>) => reviewRule({...revised,...changes},base).issues;
		expect(issue({dependencies:[["missing","scan"]]})).toContain("UNKNOWN_STEP");
		expect(issue({dependencies:[]})).toContain("CONTROL_ORDER");
		expect(issue({dependencies:[...revised.dependencies,["report","scan"]]})).toContain("CYCLE");
		expect(issue({steps:[...revised.steps,revised.steps[0]]})).toContain("DUPLICATE_STEP");
		expect(issue({steps:revised.steps.filter((s)=>!s.control)})).toContain("PROTECTED_CONTROL");
		expect(issue({steps:revised.steps.map((s)=>({...s,needs:["missing"]}))})).toContain("MISSING_INPUT");
		expect(issue({policy:"scans"})).toContain("MISSING_OBSERVATION");
		const missing = reviewRule({...revised,checks:[{op:"required",key:"never"}]},base);
		expect(missing.verification).toMatchObject({misplace:0,needs_evidence:181,accuracy:null});
		expect(missing.issues).toContain("MISSING_EVIDENCE");
		expect(issue({checks:[{op:"count_equal",key:"scan_count",equals:999}]})).toContain("FALSE_REJECT");
	});
	test("non-equipment templates never inherit the 181 scans", () => {
		const homework = templates.find((t) => t.id === "homework-collection")!.defaultRule;
		expect(reviewRule(homework, homework).verification.total).toBe(6);
		const cleaning = templates.find((t) => t.id === "cleaning-duty")!.defaultRule;
		expect(reviewRule(cleaning, cleaning)).toMatchObject({suite:"unavailable",issues:["NO_CASES"],verification:{total:0}});
		expect(reviewRule(revised, base, targetIds(3)).verification.total).toBe(19);
	});
	test("bounds inputs and rejects real identifiers and malformed targets", () => {
		const data = {template:base.template, expected_version:0,candidate:revised,plan};
		expect(twinInput.safeParse(data).success).toBe(true);
		expect(twinInput.safeParse({...data,targetItems:["X","X"]}).success).toBe(false);
		expect(twinInput.safeParse({...data,plan:{...plan,memberId:"u1"}}).success).toBe(false);
		expect(twinInput.safeParse({...data,plan:{...plan,tasks:Array(9).fill(plan.tasks[0])}}).success).toBe(false);
		expect(twinInput.safeParse({...data,plan:{...plan,dutyPoints:-1}}).success).toBe(false);
	});
});
