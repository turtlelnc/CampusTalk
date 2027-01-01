// 讲评方案生成（V4-03）：根据教师给定时长、重点、题量和复核数据生成可编辑方案。
// 纯函数：时长总和精确相等；不强制前三题、不硬凑流程；数据不足给可信替代方案。
export type Mistake = {
	number: number;
	prompt: string;
	topic: string;
	students: number;
};

export type PlanSection = {
	heading: string;
	minutes: number;
	body: string;
	question?: Mistake;
};

export type LessonPlan = {
	duration: number;
	total: number;
	sections: PlanSection[];
	excluded: Mistake[];
	tradeoff: string[];
};

const OPENING_MINUTES = 2,
	CLOSING_MINUTES = 1;

// duration >= 5；每个错题至少 1 分钟。时长装不下全部错题时按错误人数降序取舍，
// 明确列出被舍弃的题目与理由，不硬凑。
export function buildLessonPlan(duration: number, questions: Mistake[]): LessonPlan {
	if (!Number.isInteger(duration) || duration < 5 || duration > 120)
		throw new RangeError("DURATION_OUT_OF_RANGE");
	if (!questions.length) throw new RangeError("NO_REVIEWED_MISTAKES");
	const ranked = [...questions].sort((a, b) => b.students - a.students || a.number - b.number);
	const capacity = Math.max(0, duration - OPENING_MINUTES - CLOSING_MINUTES);
	// 短时长下替代方案：至少保留 1 题，其余列入取舍。
	const picked = ranked.slice(0, Math.max(1, capacity));
	const excluded = ranked.slice(picked.length);
	const tradeoff: string[] = [];
	if (excluded.length)
		tradeoff.push(
			`时长 ${duration} 分钟装不下全部 ${questions.length} 道错题，暂列 ${picked.length} 道，其余放入取舍：` +
				excluded.map((q) => `第 ${q.number} 题（${q.students} 人错）`).join("、") +
				"。可编辑方案调整或延长时长。",
		);
	if (capacity < picked.length)
		tradeoff.push("每题至少需要 1 分钟，时长不足时优先保留错误人数最多的题目。");
	// 讲题时间分配：基础 1 分钟/题，余量按错误人数加权分配。
	let questionMinutes = picked.map(() => 1);
	let remaining = capacity - picked.length;
	if (remaining > 0) {
		const weights = picked.map((q) => Math.max(1, q.students));
		const totalWeight = weights.reduce((a, b) => a + b, 0);
		const extra = weights.map((w) => Math.floor((remaining * w) / totalWeight));
		remaining -= extra.reduce((a, b) => a + b, 0);
		for (let i = 0; i < picked.length && remaining > 0; i++) {
			extra[i]++;
			remaining--;
		}
		questionMinutes = extra.map((x) => 1 + x);
	}
	const sections: PlanSection[] = [
		{
			heading: `导入 · ${OPENING_MINUTES} 分钟`,
			minutes: OPENING_MINUTES,
			body: "独立回看原题，标记出错步骤。",
		},
	];
	picked.forEach((q, i) => {
		sections.push({
			heading: `第 ${q.number} 题 · ${questionMinutes[i]} 分钟`,
			minutes: questionMinutes[i],
			body: `${q.prompt}\n围绕${q.topic || "相关知识点"}，先请学生展示原解，再对照正确步骤，最后独立订正。`,
			question: q,
		});
	});
	sections.push({
		heading: `收尾 · ${CLOSING_MINUTES} 分钟`,
		minutes: CLOSING_MINUTES,
		body: "写下一条自查规则并提交。",
	});
	const total = sections.reduce((n, s) => n + s.minutes, 0);
	if (total !== duration) throw new RangeError("TOTAL_MISMATCH");
	return { duration, total, sections, excluded, tradeoff };
}

// 生成重练草稿说明（V4-03）：明确目标、来源作业、适用班级、题目预览与发布后果；
// 原题重练与 AI 生成的新题分开标识。
export function practiceSummary(input: {
	assignmentTitle: string;
	title: string;
	numbers: number[];
	generated: boolean;
}) {
	return (
		`${input.generated ? "AI 生成新题" : "原题重练"} · 来源作业《${input.assignmentTitle}》· 题号 ${input.numbers.join("、")} · 标题「${input.title}」`
	);
}
