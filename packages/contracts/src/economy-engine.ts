import { type Scenario, type Analysis, compareInput } from "./economy.js";
type Side = Scenario["candidate"];
type Run = Side["runs"][number];
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const sorted = (ids: Iterable<string>) => Array.from(new Set(ids)).sort();
const add = (map: Map<string, number>, k: string, v: number) =>
	map.set(k, (map.get(k) ?? 0) + v);

// Attribute simultaneous categories to one activity, with the most specific
// overhead winning. Waiting extends the clock but does not consume labor.
export function measure(run: Run) {
	const byKind = {
		work: 0,
		communication: 0,
		wait: 0,
		supervision: 0,
		rework: 0,
		setup: 0,
		other: 0,
	};
	const priority = [
		"wait",
		"work",
		"other",
		"communication",
		"supervision",
		"rework",
		"setup",
	];
	const persons = new Map<string, number>(),
		roles = new Map<string, number>();
	let overlap = 0,
		ambiguous = false;
	for (const person of sorted(run.rows.map((r) => r.person))) {
		const rows = run.rows.filter((r) => r.person === person);
		const ticks = [...new Set(rows.flatMap((r) => [r.start, r.end]))].sort(
			(a, b) => a - b,
		);
		for (let i = 1; i < ticks.length; i++) {
			const active = rows
				.filter((r) => r.start <= ticks[i - 1] && r.end >= ticks[i])
				.sort((a, b) => priority.indexOf(b.kind) - priority.indexOf(a.kind));
			if (!active.length) continue;
			const duration = ticks[i] - ticks[i - 1],
				r = active[0];
			if (new Set(active.map((x) => x.role)).size > 1) ambiguous = true;
			overlap += duration * (active.length - 1);
			byKind[r.kind] += duration;
			const labor = r.kind === "wait" ? 0 : duration;
			add(persons, person, labor);
			add(roles, r.role, labor);
		}
	}
	return {
		...byKind,
		ambiguous,
		overlap,
		persons: [...persons],
		roles: [...roles],
		elapsed:
			Math.max(...run.rows.map((r) => r.end)) -
			Math.min(...run.rows.map((r) => r.start)),
		seconds: sum([...persons.values()]),
	};
}
export type Nodes = Record<
	string,
	{ input: string; value: ReturnType<typeof measure> }
>;
function total(side: Side, nodes: Nodes, old: Nodes, prefix: string) {
	const persons = new Map<string, number>(),
		roles = new Map<string, number>();
	const times = side.runs.map((run) => {
		const key = prefix + "/" + run.trialId,
			input = JSON.stringify(run);
		const node =
			old[key]?.input === input ? old[key] : { input, value: measure(run) };
		nodes[key] = node;
		for (const [k, v] of node.value.persons) add(persons, k, v);
		for (const [k, v] of node.value.roles) add(roles, k, v);
		return node.value;
	});
	const amount = (
		k:
			| "seconds"
			| "elapsed"
			| "supervision"
			| "communication"
			| "wait"
			| "setup"
			| "other"
			| "rework"
			| "overlap",
	) => sum(times.map((t) => t[k]));
	const seconds = amount("seconds");
	const entries = (m: Map<string, number>) =>
		sorted(m.keys()).map((key) => ({ key, after: m.get(key)! }));
	return {
		times,
		cost: {
			seconds,
			elapsed: amount("elapsed"),
			supervision: amount("supervision"),
			rework: amount("rework"),
			communication: amount("communication"),
			setup: amount("setup"),
			other: amount("other"),
			wait: amount("wait"),
			overlap: amount("overlap"),
			perTask: seconds / times.length,
			weekly: seconds / side.weeks,
			perRole: entries(roles),
			perPerson: entries(persons),
		},
	};
}
function changes(a: { key: string; after: number }[], b: typeof a) {
	const left = new Map(a.map((x) => [x.key, x.after])),
		right = new Map(b.map((x) => [x.key, x.after]));
	return sorted([...left.keys(), ...right.keys()]).map((key) => {
		const before = left.get(key) ?? 0,
			after = right.get(key) ?? 0;
		return { key, before, after, delta: after - before };
	});
}
export function evaluate(s: Scenario, old: Nodes = {}) {
	const nodes: Nodes = {},
		a = s.baseline,
		b = s.candidate;
	const { times: at, cost: baseline } = total(a, nodes, old, "baseline");
	const { times: bt, cost: candidate } = total(b, nodes, old, "candidate");
	const blocked: string[] = [];
	const signature = (side: Side) =>
		JSON.stringify(
			side.runs
				.map((r) => [r.trialId, sorted(r.rows.map((x) => x.person))])
				.sort(),
		);
	if (a.scope !== b.scope || a.standard !== b.standard || a.weeks !== b.weeks)
		blocked.push("SCOPE");
	if (
		signature(a) !== signature(b) ||
		new Set(a.runs.map((x) => x.trialId)).size !== at.length
	)
		blocked.push("PARTICIPANTS");
	if ([...at, ...bt].some((t) => t.ambiguous)) blocked.push("AMBIGUOUS_ROLE");
	const comparable = !blocked.length;
	const people = comparable
		? changes(baseline.perPerson, candidate.perPerson)
		: [];
	const roles = comparable ? changes(baseline.perRole, candidate.perRole) : [];
	const increase = comparable
		? Math.max(0, ...people.map((x) => x.delta))
		: null;
	const peak = comparable ? Math.max(...people.map((x) => x.after)) : null;
	const net = comparable ? baseline.seconds - candidate.seconds : null;
	if (!baseline.seconds) blocked.push("ZERO_BASELINE");
	if (net !== null && net <= 0) blocked.push("NO_GAIN");
	if (
		a.quality === null ||
		b.quality === null ||
		a.risk === null ||
		b.risk === null
	)
		blocked.push("MISSING_QUALITY");
	else {
		if (b.quality < a.quality) blocked.push("QUALITY");
		if (b.risk > a.risk) blocked.push("RISK");
	}
	if (
		increase !== null &&
		Math.max(increase, ...roles.map((r) => r.delta)) >
			Math.min(s.maxIncrease, 300)
	)
		blocked.push("TRANSFER");
	const gain = net === null ? 0 : net + candidate.setup;
	const complete = [
		a.quality,
		b.quality,
		a.risk,
		b.risk,
		a.modelCents,
		b.modelCents,
		a.serverCents,
		b.serverCents,
	];
	const deltas = at.map(
		(value, i) =>
			value.seconds -
			bt[b.runs.findIndex((x) => x.trialId === a.runs[i].trialId)]?.seconds,
	);
	const report: Analysis = {
		title: s.title,
		origin: s.origin,
		baseline,
		candidate,
		net,
		rate: net !== null && baseline.seconds ? net / baseline.seconds : null,
		paybackTasks:
			gain > 0 ? Math.ceil((candidate.setup * bt.length) / gain) : null,
		valueCents:
			net !== null && s.hourlyValueCents !== null
				? Number(
						(BigInt(net) * BigInt(s.hourlyValueCents) +
							(net < 0 ? -1800n : 1800n)) /
							3600n,
					)
				: null,
		cashDeltaCents:
			comparable &&
			[a.modelCents, b.modelCents, a.serverCents, b.serverCents].every(
				(v) => v !== null,
			)
				? a.modelCents! + a.serverCents! - b.modelCents! - b.serverCents!
				: null,
		people,
		roles,
		peak,
		increase,
		spread:
			peak === null ? null : peak - Math.min(...people.map((x) => x.after)),
		quality: b.quality,
		risk: b.risk,
		blocked,
		completeness: complete.filter((x) => x !== null).length / complete.length,
		range: comparable ? [Math.min(...deltas), Math.max(...deltas)] : null,
		dominatedBy: [],
		frontier: false,
		tradeoffs: [],
	};
	return {
		report,
		nodes,
		recomputed: Object.keys(nodes).filter((k) => nodes[k] !== old[k]).length,
	};
}

export function compare(input: unknown) {
	const { scenarios } = compareInput.parse(input);
	const results = scenarios.map((s) => evaluate(s).report);
	const vector = (r: Analysis) => [
		r.candidate.seconds,
		r.candidate.rework,
		r.candidate.supervision,
		r.spread!,
		r.increase!,
		-r.quality!,
		r.risk!,
		r.candidate.setup,
	];
	type Metric =
		| "labor"
		| "rework"
		| "supervision"
		| "spread"
		| "increase"
		| "quality"
		| "risk"
		| "setup";
	const metrics: Metric[] = [
		"labor",
		"rework",
		"supervision",
		"spread",
		"increase",
		"quality",
		"risk",
		"setup",
	];
	results.forEach((r, i) => {
		if (r.blocked.length) return;
		const x = vector(r);
		const tradeoffs = new Set<string>();
		results.forEach((alt, j) => {
			if (i === j || alt.blocked.length) return;
			if (
				JSON.stringify(scenarios[i].baseline) !==
					JSON.stringify(scenarios[j].baseline) ||
				r.origin !== alt.origin
			) {
				tradeoffs.add("SCOPE");
				return;
			}
			const y = vector(alt);
			if (y.every((n, k) => n <= x[k]) && y.some((n, k) => n < x[k]))
				r.dominatedBy.push(alt.title);
			else
				y.forEach((n, k) => {
					if (n < x[k]) tradeoffs.add(metrics[k]);
				});
		});
		r.frontier = !r.dominatedBy.length;
		r.tradeoffs = sorted(tradeoffs);
	});
	return { results };
}
