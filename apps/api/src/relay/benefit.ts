// V5-06 团队实际收益核算。净节省人分钟 = 原流程总人分钟 − 新流程总人分钟 − 一次性改造人分钟。
// 人分钟按参与者有效投入求和：同一人重叠区间去重，多人并行分别计入；
// 区分任务经过时间与总人时；缺失工时或任务不可比时显示待补证，不能按零处理。

export type Effort = {
	person: string;
	start: number; // epoch ms
	end: number; // epoch ms
	kind?: string;
	role?: string;
};

export function personMinutes(efforts: Effort[]): {
	total: number;
	byPerson: Record<string, number>;
	byRole: Record<string, number>;
	missing: Effort[];
} {
	const byPerson = new Map<string, { minutes: number; intervals: [number, number][] }>();
	const missing: Effort[] = [];
	for (const e of efforts) {
		if (!e.person || !Number.isFinite(e.start) || !Number.isFinite(e.end)) {
			missing.push(e);
			continue;
		}
		if (e.end <= e.start) continue;
		const slot = byPerson.get(e.person) ?? { minutes: 0, intervals: [] as [number, number][] };
		slot.intervals.push([e.start, e.end]);
		byPerson.set(e.person, slot);
	}
	let total = 0;
	const byRole: Record<string, number> = {};
	const out: Record<string, number> = {};
	for (const [person, slot] of byPerson) {
		// 同一个人重叠区间去重（区间并集）。
		const merged: [number, number][] = [];
		for (const [start, end] of slot.intervals.sort((a, b) => a[0] - b[0] || a[1] - b[1])) {
			const last = merged.at(-1);
			if (last && start <= last[1]) last[1] = Math.max(last[1], end);
			else merged.push([start, end]);
		}
		const minutes = merged.reduce((n, [s, e]) => n + (e - s) / 60000, 0);
		out[person] = minutes;
		total += minutes;
	}
	// 角色负担：同一个人可能承担多个角色，按 effort 各自累计。
	for (const e of efforts) {
		if (!e.role || !e.person || !Number.isFinite(e.start) || !Number.isFinite(e.end)) continue;
		if (e.end <= e.start) continue;
		byRole[e.role] = (byRole[e.role] ?? 0) + (e.end - e.start) / 60000;
	}
	return { total, byPerson: out, byRole, missing };
}

export type TrialRecord = {
	original: Effort[];
	revised: Effort[];
	oneTime: Effort[]; // 一次性改造成本，在明确评估周期内只计一次
	label?: string;
};

export type BenefitReport = {
	status: "complete" | "needs_evidence";
	originalMinutes: number;
	revisedMinutes: number;
	oneTimeMinutes: number;
	netMinutes: number;
	comparable: boolean;
	reasons: string[];
	roleBurden: { role: string; original: number; revised: number; delta: number }[];
	missing: Effort[];
};

// 计算净节省。任务不可比或缺少工时时显示待补证，禁止按零处理。
export function netBenefit(trials: TrialRecord[], options?: { evaluationWindows?: number }): BenefitReport {
	const reasons: string[] = [];
	const all: Effort[] = [];
	for (const t of trials) all.push(...t.original, ...t.revised, ...t.oneTime);
	const missing = all.filter((e) => !e.person || !Number.isFinite(e.start) || !Number.isFinite(e.end));
	if (missing.length)
		reasons.push(`${missing.length} 条投入缺少人员或时间，不能按零处理`);
	const comparable = trials.every((t) => t.original.length > 0);
	if (!comparable) reasons.push("缺少可比的原流程基线，不能按零处理");
	if (trials.some((t) => !t.original.length)) reasons.push("原流程基线缺失，显示待补证");
	// 每轮内先按人做区间去重，再把各轮结果相加：
	// 不同轮次即使复用同一占位人员名与零起点，也属于不同次执行，不能跨轮合并区间而低估收益。
	const perTrial = (pick: (t: TrialRecord) => Effort[]) =>
		trials.reduce((n, t) => n + personMinutes(pick(t)).total, 0);
	const original = perTrial((t) => t.original);
	const revised = perTrial((t) => t.revised);
	const oneTime = perTrial((t) => t.oneTime);
	const netMinutes = original - revised - oneTime;
	const roleBurden: BenefitReport["roleBurden"] = [];
	const roles = new Set([...all.map((e) => e.role ?? "")].filter(Boolean));
	for (const role of roles) {
		const originalMinutes = perTrial((t) => t.original.filter((e) => e.role === role));
		const revisedMinutes = perTrial((t) => t.revised.filter((e) => e.role === role));
		roleBurden.push({ role, original: originalMinutes, revised: revisedMinutes, delta: revisedMinutes - originalMinutes });
	}
	return {
		status: missing.length || !comparable ? "needs_evidence" : "complete",
		originalMinutes: original,
		revisedMinutes: revised,
		oneTimeMinutes: oneTime,
		netMinutes,
		comparable,
		reasons,
		roleBurden,
		missing,
	};
}

// 零基线禁止计算百分比。
export function percentSaved(report: BenefitReport): number | null {
	if (report.status !== "complete" || report.originalMinutes <= 0) return null;
	return report.netMinutes / report.originalMinutes;
}
