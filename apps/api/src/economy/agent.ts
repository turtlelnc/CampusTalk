import type { User } from "@prisma/client";
import { query } from "../../../../packages/contracts/src/economy.js";
import { audit, db } from "../core.js";
import { overview } from "./service.js";

export const descriptions = {
	list_improvement_opportunities:
		"按工时、频次、返工、交接异常、监督或缺证排序，未知值不能推算。period 为最近7/30天创建的任务及更新的提案。",
	compare_workflow_costs:
		"比较本班提案实测工时与模拟预期，核验个人与岗位负担转嫁。只比较同范围记录。",
	get_economic_evidence:
		"查阅提案依据版本、依赖及更正影响，解释采纳或改进分结算阻断原因。",
	summarize_verified_benefits:
		"汇总窗口内更新提案中仍有效的已采纳净人秒。仅限返回范围，不代表现金收益或期间发生额。",
};
export const economyTools = Object.entries(descriptions);
export async function economicRead(user: User, name: string, input: unknown) {
	const args = query.parse(input);
	const view = await overview(
		user,
		args.classId,
		{ priority: args.priority, period: args.period },
		args.proposalId,
	);
	const opportunities = name === "list_improvement_opportunities";
	const items = opportunities
		? view.opportunities
				.slice(0, 6)
				.map(({ steps: _steps, refs, ...item }) => ({
					...item,
					refs: refs.slice(-5),
					coverage: item.labor === null ? "NO_MEASUREMENT" : "SAMPLE",
					next:
						item.labor === null
							? "RECORD_BASELINE"
							: item.open
								? "VERIFY_TRIALS"
								: "SIMULATE_TWIN",
				}))
		: view.plans.slice(0, 5).map((p) => {
				const r = p.current?.report;
				return {
					proposalId: p.id,
					template: p.template,
					version: p.version,
					status: p.status,
					estimated: p.estimated,
					verified: p.verified,
					blocker: p.blocker,
					review: p.review.length,
					checks: p.checks,
					evidence: p.current
						? {
								id: p.current.id,
								revision: p.current.revision,
								digest: p.current.digest,
								dependencies: p.current.dependencies
									.slice(0, 4)
									.map((d) => [d.id, d.revision, d.field]),
								total: p.current.dependencies.length,
							}
						: null,
					coverage: r?.completeness ?? null,
					sample: r
						? {
								before: r.baseline.seconds,
								after: r.candidate.seconds,
								setup: r.candidate.setup,
								net: r.net,
								supervision: r.candidate.supervision,
								rework: r.candidate.rework,
								maxIncrease: r.increase,
								roles: r.roles,
								blocked: r.blocked,
							}
						: null,
				};
			});
	await audit(db, user.id, args.classId, "economy.tool", {
		name,
		args,
		count: items.length,
	});
	return {
		unit: "person_seconds",
		period: args.period ?? "all",
		verified: view.verified,
		estimated: view.estimated,
		truncated:
			view.truncated ||
			items.length < (opportunities ? view.opportunities : view.plans).length,
		items,
	};
}
