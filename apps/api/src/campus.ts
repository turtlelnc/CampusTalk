import { z } from "zod";
import type { User } from "@prisma/client";
import { db, check, open, hash, Failure, permit } from "./core.js";
import { id, numbers, label, source, rev } from "./shared.js";
import { endpoint } from "./provider.js";
export const scope = z.object({
	school: id,
	classes: z.array(
		z.object({
			id,
			externalId: id,
			label,
			assignments: z.array(id).default([]),
			students: z
				.array(z.object({ id, externalId: id, label: label.optional() }))
				.default([]),
		}),
	),
});
export type System = "MSH" | "MC";
const count = z.int().nonnegative();
const question = z.object({
	number: rev,
	prompt: z.string(),
	knowledgeTitle: z.string().nullish(),
	wrongCount: count,
	studentDetails: z.array(z.object({ studentKey: z.string() })),
});
const stats = z.object({
	assignment: z.object({ id, title: z.string(), subject: z.string() }),
	overview: z.object({
		reviewedCount: count,
		pendingCount: count,
		mistakeCount: count,
	}),
	highFrequencyQuestions: z.array(question),
	knowledgePoints: z.array(
		z.object({ title: z.string(), correctRate: z.number().min(0).max(1) }),
	),
	reasonDistribution: z
		.array(
			z.object({
				count: count,
				label: z.string().optional(),
				name: z.string().optional(),
				title: z.string().optional(),
			}),
		)
		.optional(),
});
export async function connect(
	user: User,
	system: System,
	classId: string,
	signal: AbortSignal,
) {
	permit(user, system === "MSH" ? "homework:read" : "moralscore:read");
	const link = await db.identity.findUnique({
			where: { owner_system: { owner: user.id, system } },
		}),
		base = process.env[`${system}_BASE_URL`];
	check(
		link && base && link.schoolId === user.schoolId,
		503,
		"INTEGRATION_UNAVAILABLE",
	);
	const map = scope.parse(link.externalScope),
		group = map.classes.find((x) => x.id === classId);
	check(group, 403);
	const token = open(link.credential, user.id + system);
	check(/^[A-Za-z0-9._~-]+$/.test(token), 503);
	async function request<T>(path: string, schema: z.ZodType<T>, body?: object) {
		signal.throwIfAborted();
		try {
			const response = await fetch(`${endpoint(base as string)}/api/${path}`, {
				method: body ? "POST" : "GET",
				redirect: "error",
				headers: {
					...(process.env[system + "_BRIDGE_KEY"]
						? { "X-Campus-Key": process.env[system + "_BRIDGE_KEY"] as string }
						: {}),
					cookie: (system === "MSH" ? "sc_session=" : "mse_session=") + token,
					...(body instanceof FormData
						? {}
						: { "Content-Type": "application/json" }),
				},
				body:
					body instanceof FormData
						? body
						: body
							? JSON.stringify(body)
							: undefined,
				signal: AbortSignal.any([
					signal,
					AbortSignal.timeout(path.endsWith("/recognize") ? 100000 : 10000),
				]),
			});
			check(
				response.ok,
				response.status === 403 ? 403 : 502,
				"INTEGRATION_ERROR",
			);
			return schema.parse(await response.json());
		} catch (e) {
			if (e instanceof Failure) throw e;
			throw new Failure(502, "INTEGRATION_ERROR");
		}
	}
	const me = z.object({
		id,
		school_id: id,
		role: z.string(),
		is_school_admin: z.union([z.boolean(), z.number()]).optional(),
	});
	const actor =
		system === "MSH"
			? await request("me", me)
			: (await request("me", z.object({ user: me }))).user;
	check(
		actor.id === link.externalUserId &&
			actor.school_id === map.school &&
			actor.role === link.externalRole,
		403,
	);
	check(
		system === "MSH"
			? actor.role === "teacher" && !actor.is_school_admin
			: ["DUTY_TEACHER", "MORAL_AFFAIRS"].includes(actor.role),
		403,
	);
	function student(key: string) {
		const s = group?.students.find((x) => x.id === key);
		check(s, 403);
		return s.externalId;
	}
	function cite(object: string, data: unknown) {
		return source.parse({
			system,
			object,
			scope: classId,
			revision: hash(data),
			queriedAt: new Date().toISOString(),
		});
	}
	const root = "teaching/assignments";
	async function homework(assignmentId: string) {
		check(system === "MSH" && group?.assignments.includes(assignmentId), 403);
		const raw = await request(
			`${root}/${assignmentId}`,
			z.object({ stats: z.looseObject({}) }),
		);
		const s = stats.parse(raw.stats);
		check(
			s.assignment.id === assignmentId && s.overview.reviewedCount > 0,
			409,
			"NO_REVIEWED_DATA",
		);
		const questions = s.highFrequencyQuestions
			.map((q) => {
				check(
					q.studentDetails.length === q.wrongCount &&
						q.studentDetails.every(
							(d) => d.studentKey && !d.studentKey.startsWith("name:"),
						),
					409,
					"UNVERIFIED_STUDENTS",
				);
				return {
					number: q.number,
					prompt: q.prompt,
					topic: q.knowledgeTitle ?? "",
					students: new Set(q.studentDetails.map((d) => d.studentKey)).size,
				};
			})
			.sort((a, b) => b.students - a.students || a.number - b.number);
		check(new Set(questions.map((q) => q.number)).size === questions.length);
		return {
			source: cite(assignmentId, raw.stats),
			questions,
			overview: s.overview,
			knowledge: s.knowledgePoints,
			reasons: s.reasonDistribution,
			assignment: s.assignment,
		};
	}
	return {
		homework,
		groupLabel: group.label,
		studentLabel: (key: string) =>
			group.students.find((x) => x.id === key)?.label,
		target(a: string, key: string) {
			check(system === "MSH" && group.assignments.includes(a), 403);
			return {
				student: student(key),
				teacher: actor.id,
				school: actor.school_id,
			};
		},
		async upload(
			a: string,
			key: string,
			files: { bytes: Uint8Array; type: string; ext: string }[],
		) {
			check(
				system === "MSH" && group.assignments.includes(a) && files.length > 0,
				403,
			);
			const data = new FormData();
			data.append("studentId", student(key));
			files.forEach((file, i) => {
				data.append(
					"files",
					new Blob([new Uint8Array(file.bytes)], { type: file.type }),
					`page-${i + 1}.${file.ext}`,
				);
			});
			const [receipt] = await request(
				`assignments/${a}/submissions`,
				z.array(z.object({ id, fileCount: rev })).length(1),
				data,
			);
			check(receipt.fileCount === files.length, 502);
			return receipt.id;
		},
		async recognize(submission: string) {
			check(system === "MSH", 403);
			return request(
				`submissions/${id.parse(submission)}/recognize`,
				z.object({
					items: z.array(z.unknown()).min(1),
					score: z.number().nullable(),
					scoreTotal: z.number(),
				}),
				{},
			);
		},
		async list() {
			check(system === "MSH", 403);
			const rows = await request(
				root,
				z.array(
					z.object({
						id,
						title: z.string(),
						subject: z.string(),
						created_at: z.string(),
					}),
				),
			);
			const items = rows.filter((x) => group.assignments.includes(x.id));
			return { items, source: cite(root, items) };
		},
		async learning(a: string, key: string) {
			check(system === "MSH" && group.assignments.includes(a), 403);
			const sid = student(key),
				data = await request(
					`${root}/${a}/students/${sid}`,
					z.object({
						student: z.object({ studentId: id, submissionCount: count }),
						knowledgePoints: z
							.array(z.object({ title: z.string() }))
							.optional(),
					}),
				);
			check(data.student.studentId === sid, 403);
			return {
				data: {
					submissions: data.student.submissionCount,
					topics: data.knowledgePoints?.map((x) => x.title),
				},
				source: cite(a, data),
			};
		},
		async behavior(key?: string) {
			check(system === "MC", 403);
			if (key) {
				const sid = student(key),
					data = await request(
						`analytics/students/${sid}`,
						z.object({
							student: z.object({ id, classId: id }),
							score: z.object({
								adds: z.number(),
								deducts: z.number(),
								recordCount: count,
							}),
							recentRecords: z.array(
								z.object({
									id,
									points: z.number().optional(),
									createdAt: z.string().optional(),
								}),
							),
						}),
					);
				check(
					data.student.id === sid && data.student.classId === group.externalId,
					403,
				);
				return {
					data: { ...data.score, records: data.recentRecords },
					source: cite("student", data),
				};
			}
			const data = await request(
				`analytics/overview?classId=${group.externalId}`,
				z.object({
					range: z.object({ from: z.string(), to: z.string() }),
					kpis: z.object({
						recordCount: count,
						totalAdds: z.number(),
						totalDeducts: z.number(),
					}),
					categories: z.array(
						z.object({
							categoryName: z.string().optional(),
							recordCount: count,
							net: z.number(),
							name: z.string().optional(),
							count: count.optional(),
							adds: z.number().optional(),
							deducts: z.number().optional(),
						}),
					),
				}),
			);
			return { data, source: cite(group.externalId, data) };
		},
		async publish(a: string, selection: number[], title: string) {
			permit(user, "homework:publish");
			check(system === "MSH" && group.assignments.includes(a), 403);
			check(process.env.MSH_PUBLISH === "true", 503, "PUBLISH_DISABLED");
			const receipt = await request(
				`${root}/${a}/mistakes-to-assignment`,
				z.object({ id, title: z.string(), questionCount: rev }),
				{
					numbers: numbers.parse(selection),
					title: label.max(80).parse(title),
				},
			);
			check(receipt.questionCount === selection.length, 502);
			return receipt;
		},
	};
}
