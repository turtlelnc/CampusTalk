import { z } from "zod";

// 受限规则引擎（V5-03）：口语班规编译为结构化规则，仅允许有限操作集合，
// 三态裁决（通过 / 不通过 / 需补证），不执行模型生成的任何代码。
// 本模块为纯函数，无数据库、无模型密钥即可复跑。

import {
	step as stepSchema,
	ruleCheck as checkSchema,
	ruleSchema,
	scenarioSchema,
	observationPolicy as policySchema,
	type Step as SharedStep,
	type RuleCheck as SharedCheck,
	type Rule as SharedRule,
} from "../../../../packages/contracts/src/index.js";
export const step = stepSchema;
export const check = checkSchema;
export const rule = ruleSchema;
export const scenario = scenarioSchema;
export const observationPolicy = policySchema;
export type Step = SharedStep;
export type Check = SharedCheck;
export type Rule = SharedRule;
export type Scenario = z.infer<typeof scenario>;
export type ObservationPolicy = SharedRule["policy"];
export type ObsValue = string | string[] | number | boolean | { at: string; actor?: string } | null;
export type Observations = Record<string, ObsValue>;

// 场景：扫码事件与最终实物是两个独立时间截面；真值只供测试或已获授权的人核实。


// 由场景与规则策略构造“工作流允许的观测”。运行时规则看不到真值与未核验的实物。
export function observe(rule: Rule, s: Scenario): Observations {
	const obs: Observations = {
		scan_count: s.scans.length,
		scan_set: [...new Set(s.scans)].sort(),
	};
	// 实物内容（physical_set）永远不进入观测：真实世界只能通过逐件核验取得。
	if (rule.policy !== "scans") {
		obs.physical_count = s.physical.length;
	}
	if (rule.policy === "scans+physical") {
		obs.verify_set = s.verify ? [...new Set(s.verify)].sort() : null;
	}
	for (const [k, v] of Object.entries(s.actors ?? {})) obs[`actor:${k}`] = v;
	// 时间观测统一为 { at: ISO 字符串 }，与 window / order 的读取方式一致。
	for (const [k, v] of Object.entries(s.at ?? {})) obs[`at:${k}`] = { at: v };
	return obs;
}

export type Verdict = "pass" | "fail" | "needs_evidence";

// 时间观测既接受 { at: ISO } 对象，也接受裸 ISO 字符串，统一解析为毫秒时间戳。
function timeOf(v: ObsValue | "missing"): number | null {
	if (v === "missing" || v === null) return null;
	if (typeof v === "string") {
		const t = Date.parse(v);
		return Number.isNaN(t) ? null : t;
	}
	if (typeof v === "object" && !Array.isArray(v) && typeof v.at === "string") {
		const t = Date.parse(v.at);
		return Number.isNaN(t) ? null : t;
	}
	return null;
}

const atKey = (k: string) => `at:${k}`;
const actorKey = (k: string) => `actor:${k}`;

function evaluate(c: Check, o: Observations): boolean | "unknown" {
	const value = (key: string): ObsValue | "missing" =>
		Object.hasOwn(o, key) ? o[key] : "missing";
	switch (c.op) {
		case "count_equal": {
			const v = value(c.key as string);
			if (v === "missing") return "unknown";
			return typeof v === "number" && v === (c.equals as number);
		}
		case "set_equal": {
			const v = value(c.key as string);
			if (v === "missing" || v === null) return "unknown";
			if (!Array.isArray(v)) return false;
			const set = (c.set as string[]).slice().sort();
			return (
				v.length === set.length &&
				[...v].sort().every((x, i) => x === set[i])
			);
		}
		case "required": {
			const v = value(c.key as string);
			return v === "missing" || v === null || v === undefined || v === ""
				? "unknown"
				: true;
		}
		case "window": {
			const at = timeOf(value(c.key as string));
			if (at === null) return "unknown";
			if (c.after && at < Date.parse(c.after as string)) return false;
			if (c.before && at > Date.parse(c.before as string)) return false;
			return true;
		}
		case "order": {
			const a = timeOf(value(atKey(c.a as string))),
				b = timeOf(value(atKey(c.b as string)));
			if (a === null || b === null) return "unknown";
			return a <= b;
		}
		case "role_separation": {
			const a = value(actorKey(c.a as string)),
				b = value(actorKey(c.b as string));
			if (a === "missing" || b === "missing" || !a || !b) return "unknown";
			return a !== b;
		}
		case "manual": {
			const v = value(c.key as string);
			return v === "missing" || !v ? "unknown" : true;
		}
		case "and": {
			const items = (c.items as Check[]).map((x) => evaluate(x, o));
			if (items.some((x) => x === false)) return false;
			if (items.some((x) => x === "unknown")) return "unknown";
			return true;
		}
		case "or": {
			const items = (c.items as Check[]).map((x) => evaluate(x, o));
			if (items.some((x) => x === true)) return true;
			if (items.some((x) => x === "unknown")) return "unknown";
			return false;
		}
		case "not": {
			const inner = evaluate(c.item as Check, o);
			return inner === "unknown" ? "unknown" : !inner;
		}
		default:
			return "unknown";
	}
}

// 三态裁决：充分证据才通过，明确违规才不通过，无法区分时标为需补证。
export function verdict(rule: Rule, s: Scenario): Verdict {
	let unknown = false;
	const observations = observe(rule, s);
	for (const c of rule.checks) {
		const result = evaluate(c, observations);
		if (result === false) return "fail";
		if (result === "unknown") unknown = true;
	}
	return unknown ? "needs_evidence" : "pass";
}

// 与真值对照：误放（错误放行）与误拒（错误拒绝）。需补证单列，不算准确率。
export function compare(rule: Rule, s: Scenario) {
	const v = verdict(rule, s);
	if (v === "needs_evidence") return "needs_evidence" as const;
	if (s.truth) return v === "pass" ? ("ok" as const) : ("misreject" as const);
	return v === "fail" ? ("ok" as const) : ("misplace" as const);
}

export function metrics(rule: Rule, scenarios: Scenario[]) {
	let misplace = 0,
		misreject = 0,
		needs = 0,
		ok = 0;
	for (const s of scenarios) {
		const r = compare(rule, s);
		if (r === "misplace") misplace++;
		else if (r === "misreject") misreject++;
		else if (r === "needs_evidence") needs++;
		else ok++;
	}
	const decided = scenarios.length - needs;
	return {
		total: scenarios.length,
		ok,
		misplace,
		misreject,
		needs_evidence: needs,
		decided,
		automaticCoverage: decided ? decided / scenarios.length : 0,
		accuracy: decided ? ok / decided : null,
	};
}

export function stepCost(s: Step) {
	return { manualMinutes: s.manualMinutes, operations: s.operations, role: s.role };
}

export function ruleCost(r: Rule) {
	const byRole = new Map<string, { manualMinutes: number; operations: number }>();
	for (const s of r.steps) {
		const c = byRole.get(s.role) ?? { manualMinutes: 0, operations: 0 };
		c.manualMinutes += s.manualMinutes;
		c.operations += s.operations;
		byRole.set(s.role, c);
	}
	return {
		manualMinutes: r.steps.reduce((n, s) => n + s.manualMinutes, 0),
		operations: r.steps.reduce((n, s) => n + s.operations, 0),
		byRole: [...byRole.entries()].map(([role, v]) => ({ role, ...v })),
	};
}