import type { Check, Rule, Scenario } from "./rule.js";

// V5-04 必须复现的 181 个情形。纯函数 + 参数化：不写死 12、181、A07。
// 真值 Q(s)：最终柜中恰好有目标集合各一套。扫码事件与最终实物是两个独立截面。

export const targetIds = (n = 12) =>
	Array.from({ length: n }, (_, i) => `A${String(i + 1).padStart(2, "0")}`);
export const EXTERNAL = "B01";

function outside(target: string[]) {
	let value = EXTERNAL;
	while (target.includes(value)) value += "-";
	return value;
}

export function truthOf(physical: string[], target: string[]) {
	const t = [...target].sort();
	return (
		physical.length === t.length &&
		[...physical].sort().every((x, i) => x === t[i])
	);
}

export function familyNormal(target: string[]): Scenario {
	return {
		id: "normal",
		scans: [...target],
		physical: [...target],
		verify: [...target],
		truth: truthOf(target, target),
	};
}

// 全齐多扫：每次任选一件额外扫描，实物齐全 → 全部合格（12 例）。
export function familyExtraScan(target: string[]): Scenario[] {
	return target.map((extra, i) => ({
		id: `extra-scan-${i + 1}`,
		scans: [...target, extra],
		physical: [...target],
		verify: [...target],
		truth: truthOf(target, target),
	}));
}

// 漏一件、重复另一件：缺一件，再从其余 11 件选一件多扫一次 → 不合格（132 例）。
export function familyMissingDuplicate(target: string[]): Scenario[] {
	const out: Scenario[] = [];
	for (const missing of target) {
		const rest = target.filter((x) => x !== missing);
		for (const dup of rest) {
			const scans = [...rest, dup]; // 12 个扫码事件：缺 missing、多 dup
			out.push({
				id: `missing-${missing}-dup-${dup}`,
				scans,
				physical: rest, // 柜内 11 件
				verify: rest,
				truth: false,
			});
		}
	}
	return out;
}

// 外班物品抵数：一件被 B01 代替，扫码与柜中均为替换后的 12 件 → 不合格（12 例）。
export function familySubstitute(target: string[]): Scenario[] {
	const other = outside(target);
	return target.map((swapped) => {
		const physical = target.map((x) => (x === swapped ? other : x));
		return {
			id: `substitute-${swapped}`,
			scans: physical,
			physical,
			verify: physical,
			truth: false,
		};
	});
}

// 扫完漏入柜：先正确扫完，入柜缺一件 → 不合格（12 例）。
export function familyScannedNotPlaced(target: string[]): Scenario[] {
	return target.map((missing) => ({
		id: `not-placed-${missing}`,
		scans: [...target],
		physical: target.filter((x) => x !== missing),
		verify: target.filter((x) => x !== missing),
		truth: false,
	}));
}

// 扫后替换：先正确扫完，入柜时一件被 B01 替换，仍有 12 件 → 不合格（12 例）。
export function familyPostScanSwap(target: string[] = targetIds()): Scenario[] {
	const other = outside(target);
	return target.map((swapped) => {
		const physical = target.map((x) => (x === swapped ? other : x));
		return {
			id: `post-scan-swap-${swapped}`,
			scans: [...target],
			physical,
			verify: physical,
			truth: false,
		};
	});
}

// 前五行 169 例（正常、全齐多扫、漏一重一、外班抵数、扫完漏入柜）。
export function first169(target: string[] = targetIds()): Scenario[] {
	return [
		familyNormal(target),
		...familyExtraScan(target),
		...familyMissingDuplicate(target),
		...familySubstitute(target),
		...familyScannedNotPlaced(target),
	];
}

// 完整 181 例：再加入扫后替换。
export function all181(target: string[] = targetIds()): Scenario[] {
	return [...first169(target), ...familyPostScanSwap(target)];
}

// 表 9.2 的四条二值规则。预期校验值由程序独立算出，不把答案写进规则。
export function binaryRule1(target: string[]): Rule {
	return {
		title: "扫码事件数恰为目标数量",
		template: "equipment-return",
		version: 1,
		goal: "扫码事件数等于目标数量",
		policy: "scans",
		steps: [],
		dependencies: [],
		exceptions: [],
		checks: [{ op: "count_equal", key: "scan_count", equals: target.length }],
	};
}
export function binaryRule2(target: string[]): Rule {
	return {
		title: "扫码去重编号集合等于目标集合",
		template: "equipment-return",
		version: 2,
		goal: "扫码去重集合等于目标集合",
		policy: "scans",
		steps: [],
		dependencies: [],
		exceptions: [],
		checks: [{ op: "set_equal", key: "scan_set", set: target }],
	};
}
export function binaryRule3(target: string[]): Rule {
	return {
		title: "扫码集合等于目标集合且柜内实物数量等于目标数量",
		template: "equipment-return",
		version: 3,
		goal: "扫码集合正确且实物数量正确",
		policy: "scans+count",
		steps: [],
		dependencies: [],
		exceptions: [],
		checks: [
			{ op: "set_equal", key: "scan_set", set: target },
			{ op: "count_equal", key: "physical_count", equals: target.length },
		],
	};
}
export function binaryRule4(target: string[]): Rule {
	return {
		title: "接收人逐件核验最终实物编号及数量",
		template: "equipment-return",
		version: 4,
		goal: "扫码正确且逐件核验编号与数量",
		policy: "scans+physical",
		steps: [],
		dependencies: [],
		exceptions: [],
		checks: [
			{ op: "set_equal", key: "scan_set", set: target },
			{ op: "set_equal", key: "verify_set", set: target },
		],
	};
}

export const binaryRules = (target: string[] = targetIds()) => ({
	"扫码事件数恰为 12": binaryRule1(target),
	"扫码去重编号集合等于目标集合": binaryRule2(target),
	"上一规则且柜内实物数量为 12": binaryRule3(target),
	"接收人准确地逐件核验最终实物编号及数量": binaryRule4(target),
});

// 演示转折：规则 3 在 169 例上全对，加入扫后替换立即出现 12 个错误放行。
export function demoTwist(target: string[] = targetIds()) {
	const rule = binaryRule3(target);
	const swapped = target.find((x) => x === "A07") ?? target[0];
	const pair = [
		familyNormal(target),
		...familyPostScanSwap(target).filter((s) => s.id === `post-scan-swap-${swapped}`),
	];
	return { rule, pair, normal: pair[0], abnormal: pair[1] };
}

// 额外覆盖：3 套、17 套、不同编号。
export function variantSets() {
	return [
		{ id: "set-3", items: ["X1", "X2", "X3"] },
		{ id: "set-17", items: Array.from({ length: 17 }, (_, i) => `K${String(i + 1).padStart(2, "0")}`) },
		{ id: "custom-ids", items: ["三角板", "量角器", "圆规", "直尺"] },
	];
}

// 跨班错物：柜中出现他班同编号物品（以来源前缀区分）。
export function crossClassWrongItem(target: string[]): Scenario {
	const swapped = target[0];
	const physical = target.map((x) => (x === swapped ? "B2/" + swapped : x));
	return {
		id: "cross-class-" + swapped,
		scans: [...target],
		physical,
		verify: physical,
		truth: false,
	};
}

// 晚到更正：先错扫一件，稍后补扫更正（事件重放后仍正确）。
export function lateCorrection(target: string[]): Scenario {
	const missing = target[target.length - 1];
	return {
		id: "late-correction",
		scans: [...target.slice(0, -1), outside(target), missing], // 多一次 B01，后补扫缺件
		physical: [...target],
		verify: [...target],
		truth: true,
	};
}

// 第二模板：匿名收交清单（作业收发）。scans=提交事件，physical=最终实收，
// verify=教师/课代表核对后的实收名单。请假豁免、重复提交、线下补交、名单修订。
export function homeworkTemplate() {
	const roster = ["s1", "s2", "s3", "s4", "s5", "s6"];
	const mk = (
		id: string,
		submissions: string[],
		received: string[],
		opts: Partial<Scenario> = {},
	): Scenario => ({
		id,
		scans: submissions,
		physical: received,
		verify: received,
		truth: truthOf(received, roster),
		...opts,
	});
	const rule: Rule = {
		title: "作业收发·实收核对",
		template: "homework-collection",
		version: 1,
		goal: "实收名单等于名单减请假豁免",
		policy: "scans+physical",
		steps: [],
		dependencies: [],
		exceptions: [],
		checks: [{ op: "set_equal", key: "verify_set", set: roster }],
	};
	return {
		roster,
		rule,
		scenarios: [
			mk("hw-normal", roster, roster),
			mk("hw-dup", [...roster, "s3"], roster), // 同一份重复提交
			mk("hw-missing", roster.slice(0, -1), roster.slice(0, -1)),
			mk("hw-exempt", roster.filter((x) => x !== "s4"), roster.filter((x) => x !== "s4"), {
				truth: true, // 请假豁免：实收不含 s4 也合格，但需豁免记录佐证
			}),
			mk("hw-offline-late", roster, roster, {
				at: { "hw-collect": "2027-01-02T09:05:00.000Z" },
			}),
			mk("hw-roster-revise", roster, [...roster, "s7"], {
				truth: truthOf([...roster, "s7"], [...roster, "s7"]),
			}),
		],
	};
}
