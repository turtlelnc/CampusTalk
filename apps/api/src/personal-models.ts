import { z } from "zod";
import {
	audit,
	hash,
	check,
	create,
	db,
	get,
	list,
	seal,
	uid,
	save,
} from "./core.js";
import { Chat, endpoint, defaults, providers } from "./provider.js";
import { sharing, modelInput, modelRevision } from "./shared.js";
import type { ModelConfig } from "@prisma/client";

const kind = "personal-model";
const stored = z.object({
	provider: modelInput.shape.provider,
	model: modelInput.shape.model,
	baseURL: z.string(),
	encryptedApiKey: z.string(),
	timeout: z.number(),
	maxOutputTokens: z.number(),
	capabilities: z.object({
		streaming: z.boolean(),
		toolCalling: z.boolean(),
		structuredOutput: z.boolean(),
		vision: z.boolean(),
	}),
});
function aad(owner: string, id: string, provider: string) {
	return [kind, owner, id, provider].join(":");
}

export function choices() {
	const builtins = Object.entries(defaults).flatMap(([provider, url]) => {
		const baseURL = process.env[`${provider.toUpperCase()}_BASE_URL`] || url;
		if (!baseURL) return [];
		return [
			{
				provider,
				baseURL: endpoint(baseURL),
				toolCalling: provider !== "compatible",
			},
		];
	});
	const custom = (process.env.CT_MODEL_URLS ?? "")
		.split(",")
		.map((x) => x.trim())
		.filter(Boolean)
		.map((url) => ({
			provider: "compatible",
			baseURL: endpoint(url),
			toolCalling: true,
		}));
	return [...builtins, ...custom].sort(
		(a, b) =>
			Number(b.provider === "deepseek") - Number(a.provider === "deepseek"),
	);
}
export async function personalModels(owner: string) {
	return (await list(db, owner, kind)).map((row) => {
		const config = stored.parse(row.body);
		return {
			id: row.id,
			revision: row.revision,
			provider: config.provider,
			name: config.model,
			model: config.model,
			baseURL: config.baseURL,
			configured: true,
			personal: true,
			capabilities: config.capabilities,
		};
	});
}
export async function resolveModel(owner: string, id: string) {
	if (id === "school-default") {
		const user = await db.user.findUniqueOrThrow({ where: { id: owner } });
		const shared = await schoolDefault(user.schoolId);
		check(shared && user.active, 403);
		return new Chat(
			shared.config,
			aad(shared.row.owner, shared.row.id, shared.config.provider),
			async () => {
				const current = await schoolDefault(user.schoolId);
				const member = await db.user.findFirst({
					where: {
						id: owner,
						active: true,
						schoolId: user.schoolId,
						role: user.role,
					},
					select: { id: true },
				});
				check(
					member &&
						current &&
						current.grant.id === shared.grant.id &&
						current.grant.revision === shared.grant.revision &&
						current.row.id === shared.row.id &&
						current.row.revision === shared.row.revision,
					403,
					"MODEL_ACCESS_CHANGED",
				);
			},
		);
	}
	if (providers.includes(id)) {
		const config = await db.modelConfig.findUnique({ where: { provider: id } });
		check(config, 503, "MODEL_UNAVAILABLE");
		return new Chat(config);
	}
	const row = await get(db, owner, kind, id);
	const config = stored.parse(row.body);
	check(
		choices().some(
			(choice) =>
				choice.provider === config.provider &&
				choice.baseURL === config.baseURL,
		),
		503,
		"MODEL_UNAVAILABLE",
	);
	return new Chat(config, aad(owner, id, config.provider));
}
export async function configureModel(owner: string, raw: unknown) {
	const input = modelInput.parse(raw);
	const choice = choices().find(
		(c) => c.provider === input.provider && c.baseURL === input.baseURL,
	);
	check(choice, 422);
	return db.$transaction(async (tx) => {
		const old = input.id ? await get(tx, owner, kind, input.id) : null;
		const previous = old ? stored.parse(old.body) : null;
		if (old) check(old.revision === input.expected_revision);
		const id = old?.id ?? uid();
		if (!input.apiKey)
			check(
				previous &&
					previous.provider === input.provider &&
					previous.baseURL === choice.baseURL,
				422,
			);
		const encryptedApiKey = input.apiKey
			? seal(input.apiKey, aad(owner, id, input.provider))
			: previous?.encryptedApiKey;
		check(encryptedApiKey, 422);
		const data: ModelConfig = {
			provider: input.provider,
			model: input.model,
			baseURL: choice.baseURL,
			encryptedApiKey,
			timeout: 45000,
			maxOutputTokens: 2048,
			capabilities: {
				streaming: true,
				toolCalling: input.toolCalling,
				structuredOutput: false,
				vision: false,
			},
		};
		if (old) await save(tx, old, data);
		else await create(tx, owner, kind, data, "", id);
		await audit(tx, owner, id, old ? "model.updated" : "model.created", {
			provider: data.provider,
		});
		return { id };
	});
}
export async function removeModel(owner: string, id: string, raw: unknown) {
	const { expected_revision } = modelRevision.parse(raw);
	return db.$transaction(async (tx) => {
		const removed = await tx.document.deleteMany({
			where: { owner, id, kind, revision: expected_revision },
		});
		check(removed.count === 1);
		await audit(tx, owner, id, "model.removed");
		return {};
	});
}
export async function testModel(owner: string, id: string) {
	const chat = await resolveModel(owner, id);
	await chat.run(
		[{ role: "user", content: "Reply with OK." }],
		[],
		AbortSignal.timeout(15000),
		async () => {},
	);
	return { connected: true };
}

// A school grants access to one exact revision. Rotating or removing the
// administrator's personal configuration invalidates the grant automatically.
export async function schoolDefault(schoolId: string) {
	const school = await db.school.findUnique({ where: { id: schoolId } });
	if (!school) return;
	const grant = await db.document.findFirst({
		where: {
			owner: school.adminId,
			kind: "school-default",
			parent: schoolId,
			user: { active: true, schoolId, role: "SCHOOL_ADMIN" },
		},
	});
	if (!grant) return;
	const pointer = grant.body as { model: string; revision: number };
	const row = await db.document.findFirst({
		where: {
			id: pointer.model,
			owner: school.adminId,
			kind,
			revision: pointer.revision,
		},
	});
	if (!row) return;
	const config = stored.parse(row.body);
	if (
		!choices().some(
			(x) => x.provider === config.provider && x.baseURL === config.baseURL,
		)
	)
		return;
	return { row, config, grant };
}
export async function shareModel(
	user: import("@prisma/client").User,
	id: string,
	raw: unknown,
) {
	const input = sharing.parse(raw);
	return db.$transaction(async (tx) => {
		const school = await tx.school.findUnique({ where: { id: user.schoolId } });
		check(school?.adminId === user.id && user.role === "SCHOOL_ADMIN", 403);
		const model = await get(tx, user.id, kind, id);
		check(model.revision === input.expected_revision);
		const dedupe = hash(["school-default", school.id]);
		const previous = await tx.document.findUnique({ where: { dedupe } });
		check((previous?.revision ?? 0) === input.grant_revision);
		const pointer = { model: input.enable ? id : "", revision: model.revision };
		if (previous) await save(tx, previous, pointer);
		else
			await create(
				tx,
				user.id,
				"school-default",
				pointer,
				school.id,
				uid(),
				dedupe,
			);
		await audit(
			tx,
			user.id,
			id,
			input.enable ? "model.shared" : "model.unshared",
		);
		return { enabled: input.enable };
	});
}
