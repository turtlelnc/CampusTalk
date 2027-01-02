import { test, expect } from "vitest";
import { examples } from "../../../packages/contracts/src/economy-demo.js";
import {
	compare,
	evaluate,
} from "../../../packages/contracts/src/economy-engine.js";
import { scenario } from "../../../packages/contracts/src/economy.js";

test("parallel labor, overhead, duplicate intervals, elapsed and waiting have separate units", () => {
	const s = examples()[0],
		rows = s.candidate.runs[0].rows;
	rows.push(
		{ ...rows[0] },
		{ ...rows[0], kind: "wait", start: 720, end: 1020 },
	);
	const { report: r } = evaluate(s);
	expect(r.baseline.seconds).toBe(3000);
	expect(r.candidate).toMatchObject({
		seconds: 2100,
		elapsed: 1020,
		overlap: 600,
		wait: 300,
		supervision: 600,
		setup: 120,
		rework: 60,
		weekly: 2100,
	});
	expect(r.net).toBe(900);
	expect(r.rate).toBe(0.3);
	expect(r.paybackTasks).toBe(1);
	expect(r.blocked).toEqual([]);
});
test("a net saving cannot excuse a monitor's extra twenty minutes", () => {
	const s = examples()[1],
		r = evaluate(s).report;
	expect(r.net).toBe(600);
	expect(r.blocked).toContain("TRANSFER");
	expect(r.roles.find((x) => x.key === "班长")?.delta).toBe(1200);
	s.maxIncrease = 1500;
	expect(evaluate(s).report.blocked).toContain("TRANSFER");
	s.candidate.runs[0].rows[1].end = 900;
	s.maxIncrease = 300;
	expect(evaluate(s).report.blocked).toEqual([]);
	s.maxIncrease--;
	expect(evaluate(s).report.blocked).toContain("TRANSFER");
});
test("incomparable periods, missing people, missing measures, quality loss and a zero denominator", () => {
	const s = examples()[0];
	s.candidate.weeks++;
	expect(evaluate(s).report.net).toBeNull();
	s.candidate.weeks--;
	s.candidate.quality = null;
	s.candidate.serverCents = null;
	expect(evaluate(s).report).toMatchObject({
		cashDeltaCents: null,
		blocked: ["MISSING_QUALITY"],
	});
	s.candidate.quality = 85;
	expect(evaluate(s).report.blocked).toContain("QUALITY");
	for (const row of s.baseline.runs[0].rows) row.kind = "wait";
	expect(evaluate(s).report).toMatchObject({
		rate: null,
		paybackTasks: null,
		net: -2100,
	});
	s.baseline.runs[0].rows.splice(2);
	expect(evaluate(s).report.net).toBeNull();
	expect(scenario.safeParse({ ...s, maxIncrease: -1 }).success).toBe(false);
});
test("financial amounts are separate, rounded once to cents", () => {
	const s = examples()[0];
	s.hourlyValueCents = 12346;
	s.candidate.modelCents = 300;
	expect(evaluate(s).report).toMatchObject({
		valueCents: 3087,
		cashDeltaCents: -300,
	});
	expect(scenario.safeParse({ ...s, hourlyValueCents: 1.5 }).success).toBe(
		false,
	);
});
test("dominance, ties, missing metrics, stable order and bounded search", () => {
	const [a, b, c] = examples();
	const missing = structuredClone(c);
	missing.candidate.risk = null;
	const scenarios = [a, b, c, { ...a, title: "tie" }, missing];
	const r = compare({ scenarios });
	expect(r).toEqual(compare({ scenarios }));
	expect(r.results.map((x) => x.frontier)).toEqual([
		true,
		false,
		false,
		true,
		false,
	]);
	expect(r.results[2].dominatedBy).toEqual([a.title, "tie"]);
	expect(() => compare({ scenarios: Array(13).fill(a) })).toThrow();
});
test("incremental calculation touches only a changed observation", () => {
	const s = examples()[0];
	const first = evaluate(s);
	expect(evaluate(s, first.nodes).recomputed).toBe(0);
	s.baseline.runs[0].rows[0].end += 1;
	const next = evaluate(s, first.nodes);
	expect(next.recomputed).toBe(1);
	expect(next.report).toEqual(evaluate(s).report);
	expect(next.report.net).toBe(901);
});

test("rank only the best available alternative per workflow, keep unknowns last",async()=>{
 const {rank}=await import("../src/economy/rank.js");
 const {plan}=await import("../../../packages/contracts/src/economy.js");
 const proposal=(id:string,template:string,estimated:number|null,status="trial")=>plan.parse({id,title:id,template,estimated,status,
 version:0,trials:[],revision:1,checks:null,current:null,blocker:null,verified:false,pending:[],review:[]});
 const rows=rank([],[
 proposal("a","one",40),proposal("b","one",60),proposal("c","one",120,"rejected"),
 proposal("d","two",null),proposal("e","three",-20)
 ],"potential");
 expect(rows.map(x=>x.potential)).toEqual([60,-20,null]);
});
