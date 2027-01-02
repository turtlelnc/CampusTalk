import * as c from "./contracts.js";
import { metrics } from "./rule.js";
import { templates } from "./templates.js";
import { all181, first169, targetIds, binaryRules, demoTwist } from "./cases.js";
import { findCounterexamples, enumerateCandidates, evaluateEdit, type RankPairs } from "./optimize.js";

export function templateList() {
	return templates.map((t) => ({
		id: t.id,
		title: t.title,
		description: t.description,
		roles: t.roles,
		defaultSteps: t.defaultRule.steps.map((s) => ({
			id: s.id,
			label: s.label,
			kind: s.kind,
			role: s.role,
			manualMinutes: s.manualMinutes,
			operations: s.operations,
			control: s.control,
		})),
	}));
}

// 运行验证：169/181 例、反例、候选简化。演示视图与引擎共用同一实现。
export function verification(input: unknown) {
	return verifyParsed(c.verifyInput.parse(input));
}

export type VerificationInput = ReturnType<typeof c.verifyInput.parse>;

export function verifyParsed(body: VerificationInput, rank?: RankPairs) {
	const rule = body.rule;
	const set = body.set ?? "all181";
	const items = body.customScenarios?.length
		? body.customScenarios
		: set === "first169"
			? first169(body.targetItems?.length ? body.targetItems : targetIds())
			: all181(body.targetItems?.length ? body.targetItems : targetIds());
	const m = metrics(rule, items);
	const { pairs } = findCounterexamples(rule, items, 12, rank);
	const { edits, checked, of, note } = enumerateCandidates(
		rule,
		Math.min(64, Math.max(1, Math.floor(16000 / items.length))),
	);
	const candidates = edits.map((edit) => {
		const r = evaluateEdit(rule, edit, items);
		return {
			edit,
			label: r.label,
			safe: r.safe,
			reason: r.reason,
			before: r.before,
			after: r.after,
		};
	});
	return {
		set,
		total: m.total,
		metrics: m,
		counterexamples: pairs,
		candidates,
		checkedRange: { checked, of, note },
	};
}

// 对照视图演示数据：返回四条二值规则、正常/异常样本对、169 与 181 例指标。
// 与 /relay/verify 共用同一引擎，前端不复制规则逻辑。
export function demoOverview() {
	const target = targetIds();
	const rules = binaryRules(target);
	const scenarios169 = first169(target);
	const scenarios181 = all181(target);
	const summary = Object.fromEntries(
		Object.entries(rules).map(([label, rule]) => [
			label,
			{
				first169: metrics(rule, scenarios169),
				all181: metrics(rule, scenarios181),
			},
		]),
	);
	const twist = demoTwist(target);
	const equipment = templates.find((t) => t.id === "equipment-return");
	if (!equipment) throw new Error("UNKNOWN_TEMPLATE");
	return {
		target,
		flow: equipment.defaultRule,
		rules: Object.entries(rules).map(([label, rule]) => ({ label, rule })),
		summary,
		twist: { normal: twist.normal, abnormal: twist.abnormal },
		counts: { first169: scenarios169.length, all181: scenarios181.length },
	};
}
