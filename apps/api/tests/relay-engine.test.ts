import { describe, test, expect } from "vitest";
import { observe, verdict, compare, metrics } from "../src/relay/rule.js";
import {
	targetIds,
	all181,
	first169,
	familyPostScanSwap,
	binaryRule1,
	binaryRule2,
	binaryRule3,
	binaryRule4,
	demoTwist,
	variantSets,
	crossClassWrongItem,
	lateCorrection,
	homeworkTemplate,
} from "../src/relay/cases.js";
import { findCounterexamples, applyEdit, evaluateEdit } from "../src/relay/optimize.js";
import { netBenefit, percentSaved, type Effort } from "../src/relay/benefit.js";
import {
	settle,
	reverse,
	summaries,
	businessKeyFor,
	settlementChecks,
	defaultConfig,
} from "../src/relay/points.js";

const T12 = targetIds();

describe("181 例场景集合", () => {
	test("完整集有 13 个合格、168 个不合格", () => {
		const all = all181();
		expect(all).toHaveLength(181);
		expect(all.filter((s) => s.truth)).toHaveLength(13);
		expect(all.filter((s) => !s.truth)).toHaveLength(168);
	});
	test("前五行 169 例，最后一行 12 例", () => {
		expect(first169()).toHaveLength(169);
		expect(familyPostScanSwap()).toHaveLength(12);
		expect(new Set(all181().map((s) => s.id)).size).toBe(181);
	});
	test("3 套与 17 套规模：1 + n*n + 3n", () => {
		for (const { items } of variantSets().filter((x) => x.id !== "custom-ids")) {
			const n = items.length;
			expect(all181(items)).toHaveLength(1 + n * n + 3 * n);
			expect(all181(items).filter((s) => s.truth)).toHaveLength(1 + n);
		}
	});
});

describe("二值规则基线表（由程序独立算出）", () => {
	test("扫码事件数恰为 12：误放 168、误拒 12", () => {
		const m = metrics(binaryRule1(T12), all181());
		expect(m.misplace).toBe(168);
		expect(m.misreject).toBe(12);
	});
	test("扫码去重集合等于目标集合：误放 24、误拒 0", () => {
		const m = metrics(binaryRule2(T12), all181());
		expect(m.misplace).toBe(24);
		expect(m.misreject).toBe(0);
	});
	test("上一规则且柜内实物数量为 12：误放 12、误拒 0", () => {
		const m = metrics(binaryRule3(T12), all181());
		expect(m.misplace).toBe(12);
		expect(m.misreject).toBe(0);
	});
	test("接收人准确地逐件核验：误放 0、误拒 0", () => {
		const m = metrics(binaryRule4(T12), all181());
		expect(m.misplace).toBe(0);
		expect(m.misreject).toBe(0);
	});
	test("规则 3 在 169 例上全对，加入扫后替换出现 12 个错误放行", () => {
		const rule = binaryRule3(T12);
		expect(metrics(rule, first169())).toMatchObject({ misplace: 0, misreject: 0 });
		const m = metrics(rule, all181());
		expect(m.misplace).toBe(12);
	});
	test("3 套与 17 套的规则表随规模缩放", () => {
		for (const { items } of variantSets().filter((x) => x.id !== "custom-ids")) {
			const n = items.length,
				all = all181(items);
			expect(metrics(binaryRule1(items), all)).toMatchObject({
				misplace: n * n + 2 * n,
				misreject: n,
			});
			expect(metrics(binaryRule2(items), all)).toMatchObject({
				misplace: 2 * n,
				misreject: 0,
			});
			expect(metrics(binaryRule3(items), all)).toMatchObject({
				misplace: n,
				misreject: 0,
			});
			expect(metrics(binaryRule4(items), all)).toMatchObject({
				misplace: 0,
				misreject: 0,
			});
		}
	});
});

describe("三态裁决与补证", () => {
	test("未核验时逐件核验规则给出需补证", () => {
		const rule = binaryRule4(T12);
		const s = { ...all181()[0], verify: null };
		expect(verdict(rule, s)).toBe("needs_evidence");
		// 扫码集合错误仍能明确拒绝；其余无法区分 → 需补证。误放/误拒保持 0。
		const m = metrics(rule, all181().map((x) => ({ ...x, verify: null })));
		expect(m.misplace).toBe(0);
		expect(m.misreject).toBe(0);
		expect(m.needs_evidence).toBe(37);
		expect(m.automaticCoverage).toBe(144 / 181);
	});
});

describe("现场可演示的转折", () => {
	test("正常与 A07 被替换的记录完全相同", () => {
		const { normal, abnormal } = demoTwist(T12);
		expect(observe(binaryRule3(T12), normal)).toEqual(observe(binaryRule3(T12), abnormal));
		expect(normal.truth).toBe(true);
		expect(abnormal.truth).toBe(false);
		expect(abnormal.physical).toContain("B01");
		expect(abnormal.physical).not.toContain("A07");
	});
	test("反例查找在 181 例上找到 12 组不可区分对", () => {
		const { pairs, indistinguishable } = findCounterexamples(binaryRule3(T12), all181());
		expect(pairs).toHaveLength(12);
		expect(indistinguishable).toBe(13);
		expect(pairs[0].nextCheck.label).toBeTruthy();
	});
	test("169 例上规则 3 无不可区分对", () => {
		const { pairs } = findCounterexamples(binaryRule3(T12), first169());
		expect(pairs).toHaveLength(0);
	});
});

describe("边界与变体", () => {
	test("晚到更正：多扫 B01 后补扫缺件", () => {
		const s = lateCorrection(T12);
		expect(s.truth).toBe(true);
		expect(compare(binaryRule1(T12), s)).toBe("misreject");
		expect(compare(binaryRule2(T12), s)).toBe("misreject");
	});
	test("跨班错物：数量与扫码都对，但编号来源不同", () => {
		const s = crossClassWrongItem(T12);
		expect(compare(binaryRule3(T12), s)).toBe("misplace");
		expect(compare(binaryRule4(T12), s)).toBe("ok");
	});
});

describe("第二模板：作业收发", () => {
	const { scenarios, roster } = homeworkTemplate();
	test("正常与重复提交均通过，缺失被拒", () => {
		const rule = homeworkTemplate().rule;
		const byId = Object.fromEntries(scenarios.map((s) => [s.id, s]));
		expect(verdict(rule, byId["hw-normal"])).toBe("pass");
		expect(verdict(rule, byId["hw-dup"])).toBe("pass");
		expect(verdict(rule, byId["hw-missing"])).toBe("fail");
	});
	test("请假豁免需要豁免记录，否则误拒", () => {
		const rule = homeworkTemplate().rule;
		const exempt = scenarios.find((s) => s.id === "hw-exempt")!;
		expect(exempt.truth).toBe(true);
		expect(verdict(rule, exempt)).toBe("fail");
		const withExemption = {
			...rule,
			checks: [
				{ op: "set_equal", key: "verify_set", set: roster.filter((x) => x !== "s4") },
			],
		};
		expect(verdict(withExemption, exempt)).toBe("pass");
	});
	test("名单修订后旧规则失效", () => {
		const rule = homeworkTemplate().rule;
		const revised = scenarios.find((s) => s.id === "hw-roster-revise")!;
		expect(revised.truth).toBe(true);
		expect(verdict(rule, revised)).toBe("fail");
	});
});

describe("流程编辑与保护", () => {
	const flowRule = {
		...binaryRule1(T12),
		steps: [
			{ id: "scan", label: "扫码登记", kind: "scan" as const, role: "值日组", manualMinutes: 4, operations: 12, needs: [], control: false },
			{ id: "copy", label: "抄写清单", kind: "record" as const, role: "值日班长", manualMinutes: 3, operations: 1, needs: [], control: false },
			{ id: "verify", label: "逐件核验", kind: "verify" as const, role: "接收人", manualMinutes: 5, operations: 12, needs: [], control: true },
			{ id: "report", label: "上报完成", kind: "report" as const, role: "值日班长", manualMinutes: 1, operations: 1, needs: [], control: false },
		],
	};
	test("控制项不可删除", () => {
		expect(() => applyEdit(flowRule, { op: "delete", stepId: "verify" })).toThrow(/CONTROL_STEP_PROTECTED/);
	});
	test("删除抄写步骤减少工作量且不增加错误放行", () => {
		const report = evaluateEdit(flowRule, { op: "delete", stepId: "copy" }, all181());
		const total = flowRule.steps.reduce((n, s) => n + s.manualMinutes, 0);
		expect(report.after.manualMinutes).toBe(total - 3);
		expect(report.safe).toBe(true);
	});
});

describe("V5-06 收益核算", () => {
	const t = (person: string, start: number, end: number, role?: string): Effort => ({
		person,
		start,
		end,
		role,
	});
	const min = (m: number) => m * 60000;
	test("测试 A：净节省 5 人分钟", () => {
		const report = netBenefit([
			{
				original: [t("班长", 0, min(12), "班长")],
				revised: [t("班长", 0, min(8), "班长")],
				oneTime: [t("提案组", 0, min(4), "提案组")],
				label: "run-1",
			},
			{
				original: [t("班长", min(100), min(112), "班长")],
				revised: [t("班长", min(100), min(107), "班长")],
				oneTime: [],
				label: "run-2",
			},
		]);
		expect(report.status).toBe("complete");
		expect(report.originalMinutes).toBe(24);
		expect(report.revisedMinutes).toBe(15);
		expect(report.oneTimeMinutes).toBe(4);
		expect(report.netMinutes).toBe(5);
	});
	test("测试 B：补记班长额外 6 人分钟，净节省变为 -1", () => {
		const report = netBenefit([
			{
				original: [t("班长", 0, min(12), "班长")],
				revised: [t("班长", 0, min(8), "班长"), t("班长", min(9), min(15), "班长")],
				oneTime: [t("提案组", 0, min(4), "提案组")],
			},
			{
				original: [t("班长", min(100), min(112), "班长")],
				revised: [t("班长", min(100), min(107), "班长")],
				oneTime: [],
			},
		]);
		expect(report.netMinutes).toBe(-1);
	});
	test("同一人重叠区间去重，多人并行分别计入", () => {
		const report = netBenefit([
			{
				original: [t("甲", 0, min(10), "值日"), t("乙", 0, min(10), "值日")],
				revised: [t("甲", 0, min(3), "值日"), t("甲", min(2), min(5), "值日"), t("乙", 0, min(4), "值日")],
				oneTime: [],
			},
		]);
		expect(report.originalMinutes).toBe(20);
		expect(report.revisedMinutes).toBe(9);
	});
	test("测试 C：岗位负担增加时报告角色负担增量", () => {
		const report = netBenefit([
			{
				original: [t("班长", 0, min(12), "班长")],
				revised: [t("普通同学", 0, min(9), "普通同学")],
				oneTime: [],
			},
		]);
		const burden = report.roleBurden.find((x) => x.role === "普通同学");
		expect(burden).toBeTruthy();
		expect(burden!.delta).toBe(9);
		expect(report.netMinutes).toBe(3);
	});
	test("缺少工时显示待补证；零基线禁止百分比", () => {
		const missing = netBenefit([
			{ original: [], revised: [{ person: "", start: 0, end: 0 }], oneTime: [] },
		]);
		expect(missing.status).toBe("needs_evidence");
		const zero = netBenefit([{ original: [], revised: [], oneTime: [] }]);
		expect(percentSaved(zero)).toBeNull();
	});
});

describe("V5-05 积分账本", () => {
	test("同一业务键只结算一次", () => {
		let ledger: ReturnType<typeof settle>["ledger"] = [];
		const key = businessKeyFor({ kind: "duty", recipientType: "person", recipientId: "u1", taskId: "t1" });
		const first = settle(ledger, {
			id: "e1",
			businessKey: key,
			kind: "duty",
			points: defaultConfig.duty.points,
			recipientType: "person",
			recipientId: "u1",
			taskId: "t1",
			reason: "值日完成",
			evidence: {},
			operatorId: "teacher",
		});
		ledger = first.ledger;
		const second = settle(ledger, {
			id: "e2",
			businessKey: key,
			kind: "duty",
			points: defaultConfig.duty.points,
			recipientType: "person",
			recipientId: "u1",
			taskId: "t1",
			reason: "换一种说法重复申请",
			evidence: {},
			operatorId: "teacher",
		});
		expect(second.duplicateOf?.id).toBe("e1");
		expect(second.ledger).toHaveLength(1);
	});
	test("冲正是追加负值条目，历史保留", () => {
		let ledger = settle([], {
			id: "e1",
			businessKey: "duty|person|u1|t1",
			kind: "duty",
			points: 2,
			recipientType: "person",
			recipientId: "u1",
			taskId: "t1",
			reason: "值日完成",
			evidence: {},
			operatorId: "teacher",
		}).ledger;
		ledger[0] = { ...ledger[0], status: "approved" };
		const r = reverse(ledger, "e1", "admin", "核验有误");
		expect(r.ledger).toHaveLength(2);
		expect(r.reversal?.points).toBe(-2);
		expect(r.ledger.find((e) => e.id === "e1")?.status).toBe("reversed");
		expect(r.ledger.find((e) => e.id === "e1")?.reversedBy).toBe(r.reversal?.id);
	});
	test("防自提自验与验证不足", () => {
		const blocked = settlementChecks("improvement", {
			proposerIds: ["g1", "g2"],
			trialGroupIds: ["g1", "g2"],
			verificationTrialIds: [],
			verificationRef: "",
		});
		expect(blocked.some((c) => c.code === "SELF_VERIFICATION" && c.blocked)).toBe(true);
		const insufficient = settlementChecks("improvement", {
			proposerIds: ["p1"],
			trialGroupIds: ["g1"],
			verificationTrialIds: [],
			verificationRef: "",
		});
		expect(insufficient.some((c) => c.code === "INSUFFICIENT_TRIALS" && c.blocked)).toBe(true);
		const missingEvidence = settlementChecks("verification", {
			proposerIds: [],
			trialGroupIds: [],
			verificationTrialIds: [],
			verificationRef: "",
		});
		expect(missingEvidence.some((c) => c.code === "MISSING_EVIDENCE" && c.blocked)).toBe(true);
	});
	test("个人、小组与班级汇总不重复计入", () => {
		let ledger = settle([], {
			id: "e1",
			businessKey: "improvement|group|g1|r1",
			kind: "improvement",
			points: 10,
			recipientType: "group",
			recipientId: "g1",
			ruleVersion: "r1",
			reason: "独立验证通过",
			evidence: {},
			operatorId: "teacher",
		}).ledger;
		ledger[0] = { ...ledger[0], status: "approved" };
		ledger = settle(ledger, {
			id: "e2",
			businessKey: "public|class|c1|r1|goal1",
			kind: "public",
			points: 20,
			recipientType: "class",
			recipientId: "c1",
			ruleVersion: "r1",
			eventRef: "goal1",
			reason: "公共目标达成",
			evidence: {},
			operatorId: "teacher",
		}).ledger;
		ledger[1] = { ...ledger[1], status: "approved" };
		const s = summaries(ledger);
		expect(s.groups).toEqual([{ id: "g1", points: 10 }]);
		expect(s.public).toBe(20);
		expect(s.persons).toEqual([]);
	});
});

describe("审查回归：时间观测与需补证", () => {
	const baseRule = {
		...binaryRule1(T12),
		template: "equipment-return",
		steps: [],
		dependencies: [],
		exceptions: [],
	};
	const s = (id: string, at: Record<string, string>, actors?: Record<string, string>) => ({
		...all181()[0],
		id,
		at,
		...(actors ? { actors } : {}),
	});
	test("window 对完整 at 证据判定通过/失败，而不是需补证", () => {
		const rule = { ...baseRule, checks: [{ op: "window", key: "at:handover", after: "2027-01-02T08:00:00.000Z", before: "2027-01-02T09:00:00.000Z" }] };
		expect(verdict(rule as never, s("in", { handover: "2027-01-02T08:30:00.000Z" }))).toBe("pass");
		expect(verdict(rule as never, s("late", { handover: "2027-01-02T09:30:00.000Z" }))).toBe("fail");
		expect(verdict(rule as never, s("none", {}))).toBe("needs_evidence");
	});
	test("order 按时间先后判定，缺失时间才需补证", () => {
		const rule = { ...baseRule, checks: [{ op: "order", a: "scan", b: "handover" }] };
		expect(verdict(rule as never, s("ok", { scan: "2027-01-02T08:00:00.000Z", handover: "2027-01-02T08:10:00.000Z" }))).toBe("pass");
		expect(verdict(rule as never, s("inverted", { scan: "2027-01-02T08:20:00.000Z", handover: "2027-01-02T08:10:00.000Z" }))).toBe("fail");
		expect(verdict(rule as never, s("missing", { scan: "2027-01-02T08:00:00.000Z" }))).toBe("needs_evidence");
	});
	test("role_separation 识别同一人执行两个步骤", () => {
		const rule = { ...baseRule, checks: [{ op: "role_separation", a: "verify", b: "report" }] };
		expect(verdict(rule as never, s("same", {}, { verify: "u1", report: "u1" }))).toBe("fail");
		expect(verdict(rule as never, s("diff", {}, { verify: "u1", report: "u2" }))).toBe("pass");
		expect(verdict(rule as never, s("unknown", {}, { verify: "u1" }))).toBe("needs_evidence");
	});
});

describe("审查回归：每轮内去重后跨轮汇总", () => {
	const min = (m: number) => m * 60000;
	const e = (person: string, start: number, end: number, role?: string): Effort => ({ person, start, end, role });
	test("两轮复用占位人名与零起点：12→8 与 12→7 应得净节省 9 人分钟", () => {
		const report = netBenefit([
			{ original: [e("原流程", 0, min(12))], revised: [e("验证组", 0, min(8))], oneTime: [] },
			{ original: [e("原流程", 0, min(12))], revised: [e("验证组", 0, min(7))], oneTime: [] },
		]);
		expect(report.status).toBe("complete");
		expect(report.originalMinutes).toBe(24);
		expect(report.revisedMinutes).toBe(15);
		expect(report.netMinutes).toBe(9);
	});
	test("同一轮内同一人重叠区间仍去重，跨轮不合并", () => {
		const report = netBenefit([
			{ original: [e("A", 0, min(12))], revised: [e("A", 0, min(6)), e("A", min(3), min(8))], oneTime: [] },
			{ original: [e("A", 0, min(12))], revised: [e("A", 0, min(5))], oneTime: [] },
		]);
		// 第 1 轮 revised 并集 0–8 = 8，第 2 轮 5，合计 13；original 24。
		expect(report.revisedMinutes).toBe(13);
		expect(report.netMinutes).toBe(11);
	});
});

describe("审查回归：冲正成对相抵", () => {
	test("已冲正原始 +2 与追加 -2 在个人汇总中相抵为 0", () => {
		let ledger = settle([], {
			id: "e1",
			businessKey: "c1|duty|person|u1|t1",
			kind: "duty",
			points: 2,
			recipientType: "person",
			recipientId: "u1",
			taskId: "t1",
			reason: "值日完成",
			evidence: {},
			operatorId: "teacher",
		}).ledger;
		ledger[0] = { ...ledger[0], status: "approved" };
		ledger = reverse(ledger, "e1", "admin", "核验有误").ledger;
		const s = summaries(ledger);
		const person = s.persons.find((p) => p.id === "u1");
		expect(person?.points ?? 0).toBe(0);
		// 待审批和已驳回不计入
		let pending = settle([], {
			id: "e2",
			businessKey: "c1|duty|person|u2|t2",
			kind: "duty",
			points: 2,
			recipientType: "person",
			recipientId: "u2",
			operatorId: "teacher",
			reason: "待审",
			evidence: {},
		}).ledger;
		expect(summaries(pending).persons).toEqual([]);
		pending = pending.map((x) => ({ ...x, status: "approved" as const }));
		expect(summaries(pending).persons).toEqual([{ id: "u2", points: 2 }]);
	});
});

