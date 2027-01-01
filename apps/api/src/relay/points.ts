// V5-05 四类协作积分（可配置初始示例）。追加式账本：允许有依据的冲正，禁止删除或覆盖。
// 纯逻辑部分无数据库依赖；服务端负责唯一业务键、事务与并发校验。

export type PointKind = "duty" | "improvement" | "verification" | "public";

export const defaultConfig: Record<PointKind, { points: number; label: string }> = {
	duty: { points: 2, label: "履职分" },
	improvement: { points: 10, label: "改进分" },
	verification: { points: 5, label: "验证分" },
	public: { points: 20, label: "班级公共积分" },
};

export type LedgerStatus =
	| "pending"
	| "unlocked"
	| "approved"
	| "disputed"
	| "reversed";

export type LedgerEntry = {
	id: string;
	businessKey: string;
	kind: PointKind;
	points: number;
	recipientType: "person" | "group" | "class";
	recipientId: string;
	taskId?: string;
	ruleVersion?: string;
	trialId?: string;
	eventRef?: string;
	reason: string;
	evidence: Record<string, unknown>;
	status: LedgerStatus;
	operatorId: string;
	reviewerId?: string;
	createdAt: string;
	reversingOf?: string; // 冲正条目指向原流水
	reversedBy?: string; // 原条目指向冲正条目
};

// 服务端唯一业务键：同一贡献只结算一次。重复点击、断网重试、改写表述均不能多领。
export function businessKeyFor(input: {
	kind: PointKind;
	recipientType: LedgerEntry["recipientType"];
	recipientId: string;
	taskId?: string;
	trialId?: string;
	eventRef?: string;
	ruleVersion?: string;
	proposalId?: string;
	scope?: string;
}) {
	const parts = [input.scope ?? "", input.kind, input.recipientType, input.recipientId];
	if (input.kind === "duty") parts.push(input.taskId ?? "");
	if (input.kind === "improvement") parts.push(input.proposalId ?? "", input.ruleVersion ?? "");
	if (input.kind === "verification") parts.push(input.trialId ?? "", input.eventRef ?? "");
	if (input.kind === "public") parts.push(input.ruleVersion ?? "", input.eventRef ?? "");
	return parts.join("|");
}

export type SettlementContext = {
	// 提议者与验证组成员，用于独立性判定。
	proposerIds: string[];
	trialGroupIds: string[];
	verificationTrialIds: string[];
	// 反例 / 独立复现的证据引用
	verificationRef: string;
};

export type SettlementCheck = {
	ok: boolean;
	blocked?: boolean;
	code?: string;
	reason: string;
};

// 防刷分：防自提自验、换组名不换人、拆单重复领奖、隐匿劳动和人为抬高基线。
// 疑点交复核，不让模型定罪：确定性条件直接拦，其余标记为需人工复核。
export function settlementChecks(
	kind: PointKind,
	ctx: SettlementContext,
): SettlementCheck[] {
	const checks: SettlementCheck[] = [];
	if (kind === "improvement") {
		const overlap = ctx.trialGroupIds.filter((id) => ctx.proposerIds.includes(id));
		if (ctx.trialGroupIds.length && overlap.length === ctx.trialGroupIds.length)
			checks.push({
				ok: false,
				blocked: true,
				code: "SELF_VERIFICATION",
				reason: "验证组与提案组是同一批人，独立性不成立",
			});
		else if (overlap.length)
			checks.push({
				ok: true,
				code: "PARTIAL_OVERLAP",
				reason: "验证组与提案组存在成员重叠，请人工复核独立性",
			});
		if (ctx.trialGroupIds.length < 2)
			checks.push({
				ok: false,
				blocked: true,
				code: "INSUFFICIENT_TRIALS",
				reason: "尚未完成两个不同小组的独立执行，改进分不满足结算条件",
			});
	}
	if (kind === "verification") {
		if (!ctx.verificationRef)
			checks.push({
				ok: false,
				blocked: true,
				code: "MISSING_EVIDENCE",
				reason: "缺少独立复现或有效反例的证据引用",
			});
	}
	return checks;
}

// 追加式账本操作：结算与冲正。全部纯函数，返回新账本快照。
export function settle(
	ledger: LedgerEntry[],
	entry: Omit<LedgerEntry, "status" | "createdAt"> & { createdAt?: string },
): { ledger: LedgerEntry[]; created?: LedgerEntry; duplicateOf?: LedgerEntry } {
	const existing = ledger.find((e) => e.businessKey === entry.businessKey && e.status !== "reversed");
	if (existing) return { ledger, duplicateOf: existing };
	const created: LedgerEntry = {
		...entry,
		status: "pending",
		createdAt: entry.createdAt ?? new Date().toISOString(),
	};
	return { ledger: [...ledger, created], created };
}

// 冲正：新增负值条目并关联原流水；原条目标记 reversedBy，历史保留。
export function reverse(
	ledger: LedgerEntry[],
	originalId: string,
	operatorId: string,
	reason: string,
): { ledger: LedgerEntry[]; reversal?: LedgerEntry } {
	const original = ledger.find((e) => e.id === originalId);
	if (!original || original.status === "reversed") return { ledger };
	const reversal: LedgerEntry = {
		id: "rev-" + originalId,
		businessKey: "rev|" + original.businessKey + "|" + reason,
		kind: original.kind,
		points: -original.points,
		recipientType: original.recipientType,
		recipientId: original.recipientId,
		taskId: original.taskId,
		ruleVersion: original.ruleVersion,
		reason,
		evidence: {},
		status: "approved",
		operatorId,
		createdAt: new Date().toISOString(),
		reversingOf: original.id,
	};
	const updated = ledger.map((e) =>
		e.id === originalId ? { ...e, status: "reversed" as const, reversedBy: reversal.id } : e,
	);
	return { ledger: [...updated, reversal], reversal };
}

// 汇总口径：个人/小组/班级三个视角；个人积分不重复计入公共账户。
export function summaries(ledger: LedgerEntry[], filter: (e: LedgerEntry) => boolean = () => true) {
	const byPerson = new Map<string, number>();
	const byGroup = new Map<string, number>();
	const byClass = new Map<string, number>();
	let publicTotal = 0;
	// 已入账与已冲正成对计入：原始 +2（reversed）与追加的 −2 冲正（approved）相抵，余额归零。
	// 待审批、已驳回的条目不计入；冲正不会删除或改写原流水。
	for (const e of ledger
		.filter(filter)
		.filter((x) => x.status === "approved" || x.status === "reversed")) {
		const value = e.points;
		if (e.recipientType === "person")
			byPerson.set(e.recipientId, (byPerson.get(e.recipientId) ?? 0) + value);
		else if (e.recipientType === "group")
			byGroup.set(e.recipientId, (byGroup.get(e.recipientId) ?? 0) + value);
		else if (e.recipientType === "class") publicTotal += value;
	}
	return {
		persons: [...byPerson.entries()].map(([id, points]) => ({ id, points })),
		groups: [...byGroup.entries()].map(([id, points]) => ({ id, points })),
		public: publicTotal,
	};
}
