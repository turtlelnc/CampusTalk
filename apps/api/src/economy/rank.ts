import type { z } from "zod";
import type {
	Plan,
	priority,
} from "../../../../packages/contracts/src/economy.js";

type Task = {
	id: string;
	template: string;
	revision: number;
	status: string;
	events: { type: string }[];
};
export function rank(
	tasks: Task[],
	plans: Plan[],
	order: z.infer<typeof priority>,
) {
	const templates = [
		...new Set([...tasks, ...plans].map((t) => t.template)),
	].sort();
	const rows = templates.map((template) => {
		const work = tasks.filter((t) => t.template === template),
			options = plans.filter((p) => p.template === template);
		const events = work.flatMap((x) => x.events);
		const count = (type: string) =>
			events.filter((e) => e.type === type).length;
		const source = options.find(
			(p) => p.current && (!p.blocker || p.blocker === "ECONOMY_UNCONFIRMED"),
		)?.current;
		const available = options.flatMap((p) =>
			p.estimated === null ||
			p.verified ||
			["rejected", "superseded", "adopted"].includes(p.status) ||
			p.current?.report.blocked.length
				? []
				: [p.estimated],
		);
		const baseline = source?.report.baseline;
		const byStep = new Map<string, number>();
		for (const run of source?.scenario.baseline.runs ?? [])
			for (const a of run.rows)
				if (a.kind !== "wait")
					byStep.set(a.step, (byStep.get(a.step) ?? 0) + a.end - a.start);
		return {
			template,
			count: work.length,
			labor: baseline?.seconds ?? null,
			supervision: baseline?.supervision ?? null,
			rework: count("task.needs_evidence"),
			handover: work.filter(
				(t) =>
					t.events.some((e) => e.type === "task.handover") &&
					t.events.some(
						(e) => e.type === "task.issue" || e.type === "task.reassigned",
					),
			).length,
			missing: work.filter(
				(t) => !t.events.some((e) => e.type === "task.evidence"),
			).length,
			open: options.filter(
				(p) => !p.verified && !["rejected", "superseded"].includes(p.status),
			).length,
			refs: [
				...work.map((t) => t.id),
				...options.map((p) => p.id),
				...(source ? [source.id] : []),
			],
			steps: [...byStep]
				.sort((a, b) => b[1] - a[1])
				.slice(0, 3)
				.map(([k]) => k),
			potential: available.length ? Math.max(...available) : null,
			setup: source?.report.candidate.setup ?? null,
			risk: source?.report.risk ?? null,
		};
	});
	const key = order === "frequency" ? "count" : order;
	return rows.sort(
		(a, b) =>
			(b[key] ?? -Infinity) - (a[key] ?? -Infinity) ||
			b.open - a.open ||
			b.count - a.count,
	);
}
