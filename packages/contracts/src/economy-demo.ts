import type { Scenario } from "./economy.js";
type Side = Scenario["baseline"];
// Fictional classroom exercise. All timing is elapsed seconds from the run start.
function side(minutes: number[], setup = 0): Side {
	const [teacher, monitor, student] = minutes;
	return {
		weeks: 1,
		scope: "A01–A12",
		standard: "12/12",
		quality: 100,
		risk: 1,
		modelCents: 0,
		serverCents: 0,
		runs: [
			{
				trialId: "demo",
				rows: [
					{
						person: "teacher",
						role: "班主任",
						kind: "supervision",
						step: "教师确认",
						start: 0,
						end: teacher * 60,
					},
					{
						person: "monitor",
						role: "班长",
						kind: "work",
						step: "班长统计",
						start: 0,
						end: monitor * 60,
					},
					{
						person: "student",
						role: "学生",
						kind: "work",
						step: "归还与扫码",
						start: 0,
						end: student * 60 - 60,
					},
					{
						person: "student",
						role: "学生",
						kind: "rework",
						step: "保管员核验",
						start: student * 60 - 60,
						end: student * 60,
					},
					...(setup
						? [
								{
									person: "teacher",
									role: "班主任",
									kind: "setup" as const,
									step: "改造",
									start: teacher * 60,
									end: (teacher + setup) * 60,
								},
							]
						: []),
				],
			},
		],
	};
}
export function examples(): Scenario[] {
	return [side([10, 8, 15], 2), side([5, 30, 5]), side([12, 9, 16], 2)].map(
		(candidate, i) => ({
			title: ["扫码清单直接交接", "班长集中复核", "双份清单"][i],
			goal: "教具归还",
			source: "fictional",
			assumption: "12/12",
			origin: "simulation",
			baseline: side([20, 10, 20]),
			candidate,
			maxIncrease: 0,
			hourlyValueCents: null,
			expectedSeconds: null,
		}),
	);
}
