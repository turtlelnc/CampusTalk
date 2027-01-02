import { observe, metrics, ruleCost, type Rule, type Scenario } from "./rule.js";

// 反例查找与流程优化（V5-03）：纯函数。
// AI 负责从自然语言提出可测试的假设，程序负责证明具体失败或报告覆盖边界。

export type CounterPair = {
	a: Scenario;
	b: Scenario;
	record: string[]; // 两边完全相同的可见记录（按规则观测值正规化）
	hidden: string[]; // 隐藏差异
	reason: string;
	nextCheck: { label: string; burden: number }; // 能区分二者的下一项检查
};

// Both engines consume only groups containing conflicting truth values.
// Keep original order in each dimension, including ties and duplicate IDs.
export type ConflictGroup = { fail: Scenario[]; pass: Scenario[] };
export type RankedPair = [distance: number, group: number, fail: number, pass: number];
export type RankPairs = (groups: ConflictGroup[], limit: number) => RankedPair[];

export function distance(a: Set<string>, b: Set<string>) {
	let size = a.size + b.size;
	for (const value of a) if (b.has(value)) size -= 2;
	return size;
}

export const rankPairs: RankPairs = (groups, limit) => {
	const selected: RankedPair[] = [];
	if (limit <= 0) return selected;
	const byDistance = (x: RankedPair, y: RankedPair) => x[0] - y[0];
	for (const [group, { fail, pass }] of groups.entries()) {
		const normal = pass.map((s) => new Set(s.physical));
		for (const [i, scenario] of fail.entries()) {
			const abnormal = new Set(scenario.physical);
			for (const [j, items] of normal.entries()) {
				const d = distance(abnormal, items);
				if (selected.length >= limit && selected[limit - 1][0] <= d) continue;
				selected.push([d, group, i, j]);
				if (selected.length >= limit) {
					selected.sort(byDistance);
					selected.length = limit;
				}
			}
		}
	}
	return selected.sort(byDistance);
};

// 对同一流程按观测值正规化分组；存在 O(a)=O(b) 且 Q(a)!=Q(b) 时给出反例对。
export function findCounterexamples(
	rule: Rule,
	scenarios: Scenario[],
	limit = Number.POSITIVE_INFINITY,
	rank: RankPairs = rankPairs,
): { pairs: CounterPair[]; groups: number; indistinguishable: number } {
	const groups = new Map<string, ConflictGroup>();
	for (const s of scenarios) {
		const key = JSON.stringify(observe(rule, s));
		let group = groups.get(key);
		if (!group) {
			group = { fail: [], pass: [] };
			groups.set(key, group);
		}
		(s.truth ? group.pass : group.fail).push(s);
	}
	const conflicts = [...groups.values()].filter((g) => g.fail.length && g.pass.length);
	const indistinguishable = conflicts.reduce((n, g) => n + g.fail.length + g.pass.length, 0);
	const pairs = rank(conflicts, limit).map(([, group, i, j]) =>
		buildPair(rule, conflicts[group].fail[i], conflicts[group].pass[j]),
	);
	return { pairs, groups: groups.size, indistinguishable };
}

export function buildPair(rule: Rule, abnormal: Scenario, normal: Scenario): CounterPair {
	const record = [...new Set(abnormal.scans)].sort().map((x) => String(x));
	const hidden: string[] = [];
	const pa = [...abnormal.physical].sort(),
		pb = [...normal.physical].sort();
	if (JSON.stringify(pa) !== JSON.stringify(pb)) {
		for (let i = 0; i < Math.max(pa.length, pb.length); i++)
			if (pa[i] !== pb[i]) hidden.push(`${pa[i] ?? "无"} → ${pb[i] ?? "无"}`);
	}
	return {
		a: abnormal,
		b: normal,
		record,
		hidden,
		reason:
			rule.policy === "scans"
				? "规则只看扫码记录，扫码去重相同但实物不同"
				: rule.policy === "scans+count"
					? "规则只看扫码与实物数量，数量相同但编号不同"
					: "扫码相同，但核验尚未进行或未覆盖编号差异",
		nextCheck: suggestCheck(rule, abnormal, normal),
	};
}

// 找能区分冲突样本的最低负担候选观察。存在未消除冲突时不声称全局最优。
export function suggestCheck(_rule: Rule, a: Scenario, b: Scenario): { label: string; burden: number } {
	const candidates: { label: string; burden: number; split: boolean }[] = [
		{
			label: "核对柜内实物数量",
			burden: 1,
			split: a.physical.length !== b.physical.length,
		},
		{
			label: "接收人逐件核对编号",
			burden: Math.max(a.physical.length, b.physical.length),
			split: [...a.physical].sort().join() !== [...b.physical].sort().join(),
		},
	];
	const hit = candidates.find((c) => c.split);
	return hit ? { label: hit.label, burden: hit.burden } : candidates[1];
}

// 规则编辑操作：删除、合并、移动步骤。控制项（人工复核/安全）不可删除。
export type RuleEdit =
	| { op: "delete"; stepId: string }
	| { op: "merge"; from: string; into: string; label: string }
	| { op: "move"; stepId: string; position: number }
	| { op: "add_check"; check: Rule["checks"][number]; label: string }
	| { op: "change_policy"; policy: Rule["policy"] };

export function applyEdit(rule: Rule, edit: RuleEdit): Rule {
	const steps = [...rule.steps];
	if (edit.op === "delete") {
		const target = steps.find((s) => s.id === edit.stepId);
		if (!target || target.control) throw new Error("CONTROL_STEP_PROTECTED");
		return { ...rule, steps: steps.filter((s) => s.id !== edit.stepId) };
	}
	if (edit.op === "merge") {
		const from = steps.find((s) => s.id === edit.from);
		const into = steps.find((s) => s.id === edit.into);
		if (!from || !into) throw new Error("UNKNOWN_STEP");
		if (from.control || into.control) throw new Error("CONTROL_STEP_PROTECTED");
		return {
			...rule,
			steps: steps
				.filter((s) => s.id !== edit.from)
				.map((s) =>
					s.id === edit.into
						? {
								...s,
								label: edit.label || s.label,
								manualMinutes: s.manualMinutes + from.manualMinutes,
								operations: s.operations + from.operations,
							}
						: s,
				),
		};
	}
	if (edit.op === "move") {
		const index = steps.findIndex((s) => s.id === edit.stepId);
		if (index < 0) throw new Error("UNKNOWN_STEP");
		const [step] = steps.splice(index, 1);
		const position = Math.max(0, Math.min(edit.position, steps.length));
		steps.splice(position, 0, step);
		return { ...rule, steps };
	}
	if (edit.op === "add_check") return { ...rule, checks: [...rule.checks, edit.check] };
	if (edit.op === "change_policy") return { ...rule, policy: edit.policy };
	return rule;
}

export type OptimizationReport = {
	edit: RuleEdit;
	label: string;
	safe: boolean;
	reason: string;
	before: ReturnType<typeof metrics> & ReturnType<typeof ruleCost>;
	after: ReturnType<typeof metrics> & ReturnType<typeof ruleCost>;
	perRun: {
		manualMinutes: number;
		operations: number;
		followUpMinutes: number;
		reworkMinutes: number;
	};
	risk: { misplace: number; misreject: number; needsEvidence: number };
};

// 对候选回放正常、异常与历史反例，比较人工时间、操作数、追问与返工成本。
// 保护必要的人工复核、安全与权限条件；无法安全简化时保留原流程。
export function evaluateEdit(
	rule: Rule,
	edit: RuleEdit,
	scenarios: Scenario[],
	options: { followUpMinutes?: number; reworkMinutes?: number } = {},
): OptimizationReport {
	const followUpMinutes = options.followUpMinutes ?? 3;
	const reworkMinutes = options.reworkMinutes ?? 6;
	const candidate = applyEdit(rule, edit);
	const before = { ...metrics(rule, scenarios), ...ruleCost(rule) };
	const after = { ...metrics(candidate, scenarios), ...ruleCost(candidate) };
	const cost = (m: { needs_evidence: number; misplace: number; misreject: number }) =>
		m.needs_evidence * followUpMinutes + (m.misplace + m.misreject) * reworkMinutes;
	const perRun = {
		manualMinutes: after.manualMinutes,
		operations: after.operations,
		followUpMinutes: cost(after),
		reworkMinutes: 0,
	};
	const risk = {
		misplace: after.misplace,
		misreject: after.misreject,
		needsEvidence: after.needs_evidence,
	};
	// 安全条件：不允许增加错误放行；控制项已被 applyEdit 保护。
	const safe = after.misplace <= before.misplace;
	const reason = safe
		? after.misplace < before.misplace
			? "错误放行减少，可在批准后试行"
			: "错误放行不增加，可进入试行验证"
		: "会增加错误放行，暂不建议删除该步骤，或先补证";
	return { edit, label: describeEdit(rule, edit), safe, reason, before, after, perRun, risk };
}

export function describeEdit(rule: Rule, edit: RuleEdit) {
	if (edit.op === "delete") {
		const s = rule.steps.find((x) => x.id === edit.stepId);
		return `删除「${s?.label ?? edit.stepId}」`;
	}
	if (edit.op === "merge") {
		const a = rule.steps.find((x) => x.id === edit.from),
			b = rule.steps.find((x) => x.id === edit.into);
		return `合并「${a?.label ?? edit.from}」到「${b?.label ?? edit.into}」`;
	}
	if (edit.op === "move") {
		const s = rule.steps.find((x) => x.id === edit.stepId);
		return `移动「${s?.label ?? edit.stepId}」到第 ${edit.position + 1} 步`;
	}
	if (edit.op === "add_check") return `新增核验：${edit.label}`;
	return `变更观测策略：${edit.policy}`;
}

export type CheckedRange = { checked: number; of: number; note: string };

// 小规模可枚举候选；规模增大时限定搜索预算并报告已检查范围。
export function enumerateCandidates(rule: Rule, budget = 64): CheckedRange & { edits: RuleEdit[] } {
	const edits: RuleEdit[] = [];
	for (const s of rule.steps) if (!s.control) edits.push({ op: "delete", stepId: s.id });
	if (rule.policy === "scans") edits.push({ op: "change_policy", policy: "scans+count" });
	if (rule.policy === "scans+count") edits.push({ op: "change_policy", policy: "scans+physical" });
	edits.push({
		op: "add_check",
		label: "增加逐件核验",
		check: { op: "set_equal", key: "verify_set", set: [] },
	});
	const checked = Math.min(edits.length, budget);
	return {
		checked,
		of: edits.length,
		note: checked < edits.length ? `仅检查前 ${checked} 个候选，未声称全局最优` : "已检查全部候选",
		edits: edits.slice(0, budget),
	};
}
