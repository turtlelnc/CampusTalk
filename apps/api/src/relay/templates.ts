import { check } from "../core.js";
import type { Rule } from "./rule.js";

// 内置可复用模板：作业收发、卫生值日、物品借还、课前教具准备（12 套教具归还）、
// 活动筹备、每周班务总结。所有模板走同一真实的创建、执行、验收与复盘路径。

export type Template = {
	id: string;
	title: string;
	description: string;
	roles: string[];
	targetItems?: string[];
	defaultRule: Rule;
};

const equipmentReturn: Template = {
	id: "equipment-return",
	title: "12 套教具归还",
	description: "课前教具使用后归还：扫码登记、数量核对、逐件核验、入柜交接。",
	roles: ["值日组", "值日班长", "接收人"],
	targetItems: Array.from({ length: 12 }, (_, i) => `A${String(i + 1).padStart(2, "0")}`),
	defaultRule: {
		title: "教具归还·扫码登记与数量核对",
		template: "equipment-return",
		version: 1,
		goal: "最终柜中恰好有目标教具各一套",
		policy: "scans+count",
		steps: [
			{ id: "scan", label: "逐件扫码登记", kind: "scan", role: "值日组", manualMinutes: 4, operations: 12, needs: [], control: false },
			{ id: "copy", label: "班长再抄一遍清单", kind: "record", role: "值日班长", manualMinutes: 3, operations: 1, needs: [], control: false },
			{ id: "count", label: "清点柜内数量", kind: "count", role: "值日班长", manualMinutes: 1, operations: 1, produces: "physical_count", needs: [], control: false },
			{ id: "verify", label: "接收人逐件核验编号", kind: "verify", role: "接收人", manualMinutes: 5, operations: 12, needs: [], control: true, produces: "verify_set" },
			{ id: "report", label: "上报完成", kind: "report", role: "值日班长", manualMinutes: 1, operations: 1, needs: [], control: false },
		],
		dependencies: [["scan", "copy"], ["copy", "count"], ["count", "verify"], ["verify", "report"]],
		exceptions: ["数量不符立即上报", "发现外班物品单独存放并上报"],
		checks: [
			{ op: "set_equal", key: "scan_set", set: Array.from({ length: 12 }, (_, i) => `A${String(i + 1).padStart(2, "0")}`) },
			{ op: "count_equal", key: "physical_count", equals: 12 },
		],
	},
};

const homeworkCollection: Template = {
	id: "homework-collection",
	title: "作业收发",
	description: "按名单收交作业、核对请假豁免、登记补交、汇总给任课教师。",
	roles: ["课代表", "小组长", "任课教师"],
	defaultRule: {
		title: "作业收发·实收核对",
		template: "homework-collection",
		version: 1,
		goal: "实收名单等于名单减请假豁免",
		policy: "scans+physical",
		steps: [
			{ id: "collect", label: "按名单收齐作业", kind: "manual", role: "课代表", manualMinutes: 6, operations: 1, needs: [], control: false },
			{ id: "record", label: "登记实收名单", kind: "record", role: "课代表", manualMinutes: 3, operations: 1, needs: [], control: false },
			{ id: "exempt", label: "核对请假豁免", kind: "review", role: "任课教师", manualMinutes: 2, operations: 1, needs: [], control: true },
			{ id: "handin", label: "交给任课教师", kind: "handover", role: "课代表", manualMinutes: 2, operations: 1, needs: [], control: false },
		],
		dependencies: [["collect", "record"], ["record", "exempt"], ["exempt", "handin"]],
		exceptions: ["线下补交单独登记并注明时间"],
		checks: [{ op: "set_equal", key: "verify_set", set: [] }],
	},
};

const cleaningDuty: Template = {
	id: "cleaning-duty",
	title: "卫生值日",
	description: "值日分工、完成登记、班长检查、异常上报。",
	roles: ["值日组", "值日班长"],
	defaultRule: {
		title: "卫生值日·完成检查",
		template: "cleaning-duty",
		version: 1,
		goal: "各值日岗位完成并经班长检查",
		policy: "scans",
		steps: [
			{ id: "duty", label: "按分工完成值日", kind: "manual", role: "值日组", manualMinutes: 10, operations: 1, needs: [], control: false },
			{ id: "check", label: "班长逐岗检查", kind: "verify", role: "值日班长", manualMinutes: 4, operations: 6, needs: [], control: true },
			{ id: "report", label: "登记完成", kind: "report", role: "值日班长", manualMinutes: 1, operations: 1, needs: [], control: false },
		],
		dependencies: [["duty", "check"], ["check", "report"]],
		exceptions: ["请假替补需在分派时登记"],
		checks: [{ op: "required", key: "check" }],
	},
};

const itemLoan: Template = {
	id: "item-loan",
	title: "班级物品借还",
	description: "借用登记、归还核对、逾期提醒。",
	roles: ["保管员", "借用人"],
	defaultRule: {
		title: "物品借还·登记与归还",
		template: "item-loan",
		version: 1,
		goal: "借出物品全部归还或登记延期",
		policy: "scans+count",
		steps: [
			{ id: "lend", label: "借出登记", kind: "record", role: "保管员", manualMinutes: 1, operations: 1, needs: [], control: false },
			{ id: "back", label: "归还登记", kind: "scan", role: "借用人", manualMinutes: 1, operations: 1, needs: [], control: false },
			{ id: "check", label: "保管员核对", kind: "verify", role: "保管员", manualMinutes: 2, operations: 1, needs: [], control: true },
		],
		dependencies: [["lend", "back"], ["back", "check"]],
		exceptions: ["延期需本人申请并登记新日期"],
		checks: [{ op: "required", key: "back" }],
	},
};

const equipmentPrep: Template = {
	id: "equipment-prep",
	title: "课前教具准备",
	description: "课前领取教具、摆放到位、课后归还交接。",
	roles: ["值日组", "任课教师"],
	defaultRule: {
		title: "课前教具准备·领取与归还",
		template: "equipment-prep",
		version: 1,
		goal: "上课前教具到位，课后归还齐全",
		policy: "scans+count",
		steps: [
			{ id: "take", label: "课前领取登记", kind: "scan", role: "值日组", manualMinutes: 2, operations: 1, needs: [], control: false },
			{ id: "place", label: "摆放到讲台", kind: "manual", role: "值日组", manualMinutes: 2, operations: 1, needs: [], control: false },
			{ id: "back", label: "课后归还核验", kind: "verify", role: "值日组", manualMinutes: 3, operations: 1, needs: [], control: true },
		],
		dependencies: [["take", "place"], ["place", "back"]],
		exceptions: ["任课教师当面清点"],
		checks: [{ op: "required", key: "back" }],
	},
};

const activityPrep: Template = {
	id: "activity-prep",
	title: "活动筹备",
	description: "班会活动分工筹备、物料清点、场地确认、总结。",
	roles: ["筹备组", "班主任"],
	defaultRule: {
		title: "活动筹备·分工与验收",
		template: "activity-prep",
		version: 1,
		goal: "筹备分工完成并经班主任确认",
		policy: "scans",
		steps: [
			{ id: "plan", label: "列出筹备分工", kind: "record", role: "筹备组", manualMinutes: 3, operations: 1, needs: [], control: false },
			{ id: "do", label: "按分工执行", kind: "manual", role: "筹备组", manualMinutes: 20, operations: 1, needs: [], control: false },
			{ id: "confirm", label: "班主任验收", kind: "verify", role: "班主任", manualMinutes: 4, operations: 1, needs: [], control: true },
		],
		dependencies: [["plan", "do"], ["do", "confirm"]],
		exceptions: ["物料缺失提前上报采购"],
		checks: [{ op: "required", key: "confirm" }],
	},
};

const weeklySummary: Template = {
	id: "weekly-summary",
	title: "每周班务总结",
	description: "汇总本周班务完成情况、异常与下周安排。",
	roles: ["值日班长", "班主任"],
	defaultRule: {
		title: "每周班务总结·汇总与确认",
		template: "weekly-summary",
		version: 1,
		goal: "本周班务汇总完整并经班主任确认",
		policy: "scans",
		steps: [
			{ id: "collect", label: "汇总本周记录", kind: "manual", role: "值日班长", manualMinutes: 5, operations: 1, needs: [], control: false },
			{ id: "draft", label: "起草总结", kind: "report", role: "值日班长", manualMinutes: 4, operations: 1, needs: [], control: false },
			{ id: "confirm", label: "班主任确认", kind: "verify", role: "班主任", manualMinutes: 3, operations: 1, needs: [], control: true },
		],
		dependencies: [["collect", "draft"], ["draft", "confirm"]],
		exceptions: ["异常事项单独列出并注明处理状态"],
		checks: [{ op: "required", key: "confirm" }],
	},
};

export const templates: Template[] = [
	equipmentReturn,
	homeworkCollection,
	cleaningDuty,
	itemLoan,
	equipmentPrep,
	activityPrep,
	weeklySummary,
];

export function templateById(id: string) {
	const template = templates.find((t) => t.id === id);
	check(template,422,"UNKNOWN_TEMPLATE");
	return template;
}
