import { traceToolAllowed } from "./trace.js";
import { setTimeout as wait } from "node:timers/promises";
import type { User } from "@prisma/client";
import type { ModelProvider } from "./provider.js";
import { check, Failure } from "./core.js";
import { EvidenceRegistry } from "./memory.js";
import { allowed } from "./tools.js";
import { containsToolMarkup } from "./public-content.js";

type Group = { system: string; id: string; students: { id: string }[] };

// Per-task policy and model loop. No provider-specific response may execute a
// tool directly, and retries apply to model generation only.
export class CampusTraceHarness {
	readonly evidence: EvidenceRegistry;

	private created = false;
	private failed = new Set<string>();
	private catalog;
	constructor(
		private provider: ModelProvider,
		user: User,
		private groups: Group[],
		private signal: AbortSignal,
		private selected?: string,
		private budget = 16,
		scopes: string[] = [],
		history = false,
	) {
		this.evidence = new EvidenceRegistry(selected);
		this.catalog = allowed(user).filter(
			(tool) =>
				traceToolAllowed(tool.name, scopes, history) &&
				tool.requiredPermissions.every((p) => {
					const system = p.startsWith("homework:")
						? "MSH"
						: p.startsWith("moralscore:")
							? "MC"
							: undefined;
					return (
						!system ||
						groups.some(
							(g) => g.system === system && process.env[system + "_BASE_URL"],
						)
					);
				}),
		);
	}
	async next(messages: object[]) {
		const tools = this.catalog
			.filter((t) => !this.created || t.name !== "create_space")
			.map((t) => ({
				type: "function",
				function: {
					name: t.name,
					description: t.description,
					parameters: t.inputSchema,
				},
			}));
		const generate = () =>
			this.provider.run(
				messages,
				this.budget ? tools : [],
				this.signal,
				async () => {},
			);
		const turn = await generate().catch(async (error) => {
			this.signal.throwIfAborted();
			if (
				!(error instanceof Failure) ||
				![429, 502, 504].includes(error.status)
			)
				throw error;
			await wait(750, undefined, { signal: this.signal });
			return generate();
		});
		this.signal.throwIfAborted();
		check(turn.calls.length <= this.budget, 409, "TOOL_LIMIT");
		this.budget -= turn.calls.length;
		if (!turn.calls.length) {
			check(!containsToolMarkup(turn.text), 502, "INVALID_TOOL_RESPONSE");
			check(!this.failed.size, 422, "CHANGE_NOT_SAVED");
		}
		return turn;
	}
	validate(actor: User, name: string, raw: unknown) {
		const def = this.catalog.find((t) => t.name === name);
		check(def && allowed(actor).includes(def), 403);
		const input = def.input.parse(raw);
		if (name === "create_space")
			check(!this.created && !this.selected, 409, "USE_EXISTING_SPACE");
		if (
			this.selected &&
			input &&
			typeof input === "object" &&
			"space_id" in input
		)
			check(input.space_id === this.selected, 403);
		if (name === "grade_homework") {
			const args = input as { classId: string; studentId: string };
			const matches = this.groups
				.filter((g) => g.system === "MSH" && g.id === args.classId)
				.flatMap((g) => g.students);
			check(
				matches.length === 1 && matches[0].id === args.studentId,
				403,
				"UNVERIFIED_STUDENT",
			);
		}
		return input;
	}
	committed(name: string) {
		if (name === "create_space") this.created = true;
		this.failed.delete(name);
	}
	rejected(name: string) {
		if (
			[
				"propose_fact_update",
				"propose_fact",
				"refresh_space",
				"propose_archive",
				"propose_schema_update",
				"compare_mastery",
				"propose_school_change",
			].includes(name)
		)
			this.failed.add(name);
	}
}
