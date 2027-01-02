import type { RuleIssue, RuleReview } from "../../../../packages/contracts/src/twin.js";
import { all181, homeworkTemplate, targetIds } from "./cases.js";
import { findCounterexamples } from "./optimize.js";
import { metrics, ruleCost, verdict, type Rule, type Check } from "./rule.js";

// Stable Kahn order: among available tasks use input order, never locale,
// random numbers, wall time or database iteration order.
export function ordered(ids: string[], edges: [string, string][]) {
	const pending = new Map(ids.map((id) => [id, new Set<string>()]));
	for (const [from, to] of edges) {
		if (!pending.has(from) || !pending.has(to)) return null;
		pending.get(to)?.add(from);
	}
	const order: string[] = [];
	while (pending.size) {
		const ready = [...pending].find(([, incoming]) => !incoming.size);
		if (!ready) return null;
		order.push(ready[0]);
		pending.delete(ready[0]);
		for (const incoming of pending.values()) incoming.delete(ready[0]);
	}
	return order;
}

const stable = (value: unknown): unknown =>
	Array.isArray(value)
		? value.map(stable)
		: value && typeof value === "object"
			? Object.fromEntries(
					Object.keys(value as Record<string, unknown>)
						.sort()
						.map((key) => [key, stable((value as Record<string, unknown>)[key])]),
				)
			: value;
const same = (a: unknown, b: unknown) =>
	JSON.stringify(stable(a)) === JSON.stringify(stable(b));
const difference = (a: Rule["dependencies"], b: Rule["dependencies"]) => {
	const existing = new Set(b.map((edge) => JSON.stringify(edge)));
	return a.filter((edge) => !existing.has(JSON.stringify(edge)));
};
export function diffRules(before: Rule, after: Rule) {
	const original = new Map(before.steps.map((s) => [s.id, s]));
	const revised = new Map(after.steps.map((s) => [s.id, s]));
	return {
		removed: [...original.keys()].filter((id) => !revised.has(id)),
		added: [...revised.keys()].filter((id) => !original.has(id)),
		changed: [...original.keys()].filter((id) => revised.has(id) && !same(original.get(id), revised.get(id))),
		addedDependencies: difference(after.dependencies, before.dependencies),
		removedDependencies: difference(before.dependencies, after.dependencies),
		checksChanged: !same(before.checks, after.checks),
		policyChanged: before.policy !== after.policy,
		goalChanged: before.goal !== after.goal,
		exceptionsChanged: !same(before.exceptions, after.exceptions),
		minutesBefore: ruleCost(before).manualMinutes,
		minutesAfter: ruleCost(after).manualMinutes,
	};
}

// Earlier clients submitted the unmodified dependency list after dropping
// a redundant copy step. Only bridge inherited edges of redundant records.
// A new dangling edge, producer or control is always an error.
export function proposalRule(base: Rule, candidate: Rule): Rule {
	if (!candidate.steps.length && !candidate.dependencies.length)
		return { ...candidate, steps: base.steps, dependencies: base.dependencies };
	if (!same(base.dependencies, candidate.dependencies)) return candidate;
	let edges = candidate.dependencies;
	for (const step of base.steps) {
		if (step.kind !== "record" || step.control || step.produces ||
			candidate.steps.some((s) => s.id === step.id)) continue;
		const incoming = edges.filter(([, to]) => to === step.id);
		const outgoing = edges.filter(([from]) => from === step.id);
		if (incoming.length * outgoing.length > 512) return candidate;
		edges = edges.filter(([from, to]) => from !== step.id && to !== step.id);
		for (const [from] of incoming)
			for (const [, to] of outgoing)
				if (!edges.some(([a,b]) => a === from && b === to)) edges.push([from, to]);
	}
	return { ...candidate, dependencies: edges };
}

function observationKeys(check: Check): string[] {
	if (check.op === "not") return observationKeys(check.item as Check);
	if (check.op === "and" || check.op === "or") return (check.items as Check[]).flatMap(observationKeys);
	return typeof check.key === "string" ? [check.key] : [];
}

export function structure(rule: Rule, base: Rule) {
	const issues = new Set<RuleIssue>();
	const steps = new Map(rule.steps.map((s) => [s.id, s]));
	const edges = rule.dependencies;
	if (!steps.size) issues.add("NO_WORKFLOW");
	if (steps.size !== rule.steps.length) issues.add("DUPLICATE_STEP");
	if (edges.some(([a,b]) => !steps.has(a) || !steps.has(b))) issues.add("UNKNOWN_STEP");
	const order = ordered([...steps.keys()], edges);
	if (!order && !issues.has("UNKNOWN_STEP")) issues.add("CYCLE");
	const ancestors = new Map<string, Set<string>>();
	for (const id of order ?? []) {
		const prior = new Set<string>();
		for (const [from, to] of edges) if (to === id) {
			prior.add(from);
			for (const parent of ancestors.get(from) ?? []) prior.add(parent);
		}
		ancestors.set(id, prior);
		const s = steps.get(id);
		for (const need of s?.needs ?? []) {
			if (![...prior].some((key) => steps.get(key)?.produces === need)) issues.add("MISSING_INPUT");
		}
	}
	for (const original of base.steps.filter((s) => s.control)) {
		const current = steps.get(original.id);
		if (!current?.control || current.kind !== original.kind || current.produces !== original.produces)
			issues.add("PROTECTED_CONTROL");
	}
	if (rule.template === "equipment-return") {
		const scan = rule.steps.find((s) => s.kind === "scan");
		const verify = rule.steps.find((s) => s.kind === "verify" && s.control && s.produces === "verify_set");
		const count = rule.steps.find((s) => s.kind === "count" && s.produces === "physical_count");
		const keys = new Set(rule.checks.flatMap(observationKeys));
		if ((keys.has("verify_set") && (!verify || rule.policy !== "scans+physical")) ||
			(keys.has("physical_count") && (!count || rule.policy === "scans")) ||
			((keys.has("scan_set") || keys.has("scan_count")) && !scan)) issues.add("MISSING_OBSERVATION");
		if (!verify) issues.add("PROTECTED_CONTROL");
		if (verify && order) {
			const inputs = ancestors.get(verify.id);
			if ((scan && !inputs?.has(scan.id)) || (count && !inputs?.has(count.id)) ||
				rule.steps.some((s) => s.kind === "report" && !ancestors.get(s.id)?.has(verify.id)))
				issues.add("CONTROL_ORDER");
		}
	}
	return { issues, order };
}

// Never reinterpret an equipment scan as a cleaning inspection. The other
// templates can be scheduled but remain unvalidated until they have cases.
export function reviewRule(rule: Rule, base: Rule, targets: string[] = targetIds()): RuleReview {
	const suite = rule.template === "equipment-return" ? "equipment" :
		rule.template === "homework-collection" ? "homework" : "unavailable";
	const cases = suite === "equipment" ? all181(targets.length ? targets : targetIds()) :
		suite === "homework" ? homeworkTemplate().scenarios : [];
	const { issues } = structure(rule, base);
	if (!rule.checks.length) issues.add("MISSING_CHECK");
	const measured = metrics(rule, cases);
	// Keep derived ratios stable across MySQL JSON and JavaScript double
	// renderers. All gate decisions use the original exact integer counts.
	const verification = {
		...measured,
		accuracy: measured.accuracy === null ? null : Number(measured.accuracy.toFixed(10)),
		automaticCoverage: Number(measured.automaticCoverage.toFixed(10)),
	};
	if (!cases.length) issues.add("NO_CASES");
	if (verification.misplace) issues.add("FALSE_PASS");
	if (verification.misreject) issues.add("FALSE_REJECT");
	if (verification.needs_evidence) issues.add("MISSING_EVIDENCE");
	const examples: RuleReview["examples"] = [];
	for (const sample of cases) {
		const expected = sample.truth ? "pass" : "fail";
		const actual = verdict(rule, sample);
		if (actual !== expected && !examples.some((s) => s.actual === actual))
			examples.push({id: sample.id, expected, actual});
		if (examples.length === 3) break;
	}
	const [pair] = findCounterexamples(rule, cases, 1).pairs;
	return {
		suite, verification, issues: [...issues], examples,
		pair: pair ? {
			normal: pair.b.id, abnormal: pair.a.id,
			hidden: pair.hidden, nextCheck: pair.nextCheck.label,
		} : null,
	};
}
