import type { User } from "@prisma/client";
import type { z } from "zod";
import * as c from "./shared.js";
import {
	audit,
	check,
	create,
	db,
	get,
	hash,
	list,
	save,
	seal,
	type Tx,
} from "./core.js";
import {
	destination,
	query,
	type Connection,
	type Kind,
} from "./connectors.js";

type Scope = z.infer<typeof c.scopeName>;
type Policy = {
	grants: { id: string; scopes: Scope[] }[];
	links: Connection[];
};
type Change = z.infer<typeof c.schoolChange>;
type Proposal = { action: Change; revision: number };
const defaults: z.infer<typeof c.preferences> = {
	enabled: false,
	memories: [],
	sources: [c.officialIndex],
	plugins: [],
	budget: 16,
};
async function profile(tx: Tx, u: User) {
	const key = hash(["preferences", u.id, u.schoolId]);
	const row = await tx.document.findUnique({ where: { dedupe: key } });
	return {
		key,
		row,
		value: row ? c.preferences.parse(row.body) : structuredClone(defaults),
	};
}
async function access(tx: Tx, u: User) {
	const member = await tx.user.findUnique({ where: { id: u.id } });
	check(
		member?.active && member.schoolId === u.schoolId && member.role === u.role,
		403,
	);
	const school = await tx.school.findUnique({ where: { id: u.schoolId } });
	const superAdmin = school?.adminId === u.id && u.role === "SCHOOL_ADMIN";
	const key = hash(["policy", u.schoolId]);
	const row = await tx.document.findUnique({ where: { dedupe: key } });
	const policy: Policy = row
		? (row.body as unknown as Policy)
		: { grants: [], links: [] };
	const scopes = superAdmin
		? [...c.scopeName.options]
		: school && u.role === "TEACHER"
			? (policy.grants.find((x) => x.id === u.id)?.scopes ?? [])
			: [];
	return {
		superAdmin,
		scopes,
		school,
		policy,
		key,
		row,
		revision: row?.revision ?? 0,
	};
}
export async function traceView(u: User) {
	const [p, a] = await Promise.all([profile(db, u), access(db, u)]);
	const members = a.scopes.includes("members")
		? await db.user.findMany({
				where: { schoolId: u.schoolId, role: "TEACHER" },
				select: { id: true, username: true, active: true },
				orderBy: { username: "asc" },
			})
		: [];
	const proposals = await list(db, u.id, "trace-proposal", u.schoolId);
	return c.traceView.parse({
		personal: p.value,
		revision: p.row?.revision ?? 0,
		schoolRevision: a.revision,
		school: a.school?.name ?? "",
		superAdmin: a.superAdmin,
		scopes: a.scopes,
		members: members.map(({ id, ...m }) => ({
			...m,
			scopes: a.policy.grants.find((g) => g.id === id)?.scopes ?? [],
		})),
		connectors: a.scopes.includes("connectors")
			? a.policy.links.map(({ kind, url }) => ({ kind, url }))
			: [],
		proposals: proposals.map((x) => ({ id: x.id, ...(x.body as object) })),
	});
}
export async function contextFor(u: User) {
	const { value } = await profile(db, u);
	const a = await access(db, u);
	return {
		budget: value.budget,
		history: !!value.history && u.role !== "STUDENT",
		memories:
			value.enabled && u.role !== "STUDENT" ? value.memories.slice(-20) : [],
		scopes: a.scopes,
		connectors: a.scopes.includes("connectors")
			? a.policy.links.map((x) => x.kind)
			: [],
	};
}
function authorize(scopes: Scope[], action: Change) {
	const scope =
		action.op === "member"
			? "members"
			: action.op === "rename"
				? "profile"
				: "connectors";
	check(scopes.includes(scope), 403);
}
export async function proposeChange(tx: Tx, u: User, input: unknown) {
	const action = c.schoolChange.parse(input);
	const a = await access(tx, u);
	authorize(a.scopes, action);
	if (action.op === "connect") destination(action.kind, action.url);
	check((await list(tx, u.id, "trace-proposal", u.schoolId)).length < 20, 409);
	await create(
		tx,
		u.id,
		"trace-proposal",
		{ action, revision: a.revision },
		u.schoolId,
	);
	return { pending: true, action };
}
export async function readConnector(u: User, kind: Kind) {
	const a = await access(db, u);
	const link = a.policy.links.find((x) => x.kind === kind);
	check(a.scopes.includes("connectors") && link, 403);
	return query(u.schoolId, link);
}
async function storeProfile(
	tx: Tx,
	u: User,
	p: Awaited<ReturnType<typeof profile>>,
) {
	if (p.row) await save(tx, p.row, p.value);
	else
		await create(
			tx,
			u.id,
			"preferences",
			p.value,
			u.schoolId,
			undefined,
			p.key,
		);
}
export async function remember(tx: Tx, u: User, text: string) {
	const note =
		/^(?:(?:请记住|记住|請記住|記住)[:：\s]*|remember[:：\s]+|(?=我习惯|我習慣|我偏好|我希望以后|我希望以後|I prefer ))(.{1,400})$/iu
			.exec(text.trim())?.[1]
			?.trim();
	if (
		!note ||
		u.role === "STUDENT" ||
		/(?:api[ _-]?key|password|密钥|密鑰|密码|密碼|token|sk-)/i.test(note)
	)
		return;
	const p = await profile(tx, u);
	if (!p.value.enabled || p.value.memories.includes(note)) return;
	check(p.value.memories.length < 40, 422);
	p.value.memories.push(note);
	await storeProfile(tx, u, p);
	await audit(tx, u.id, u.id, "memory.saved");
}
export async function changeTrace(u: User, raw: unknown) {
	const { revision, action } = c.traceAction.parse(raw);
	await db.$transaction(async (tx) => {
		const a = await access(tx, u);
		if (action.op === "preferences") {
			const p = await profile(tx, u);
			check((p.row?.revision ?? 0) === revision);
			check(
				u.role !== "STUDENT" ||
					(!action.value.enabled &&
						!action.value.history &&
						!action.value.memories.length),
				403,
			);
			p.value = action.value;
			await storeProfile(tx, u, p);
			await audit(tx, u.id, u.id, "preferences.changed");
			return;
		}
		check(a.school, 403);
		let change: Exclude<typeof action, { op: "confirm" }>;
		if (action.op === "confirm") {
			const row = await get(
				tx,
				u.id,
				"trace-proposal",
				action.proposal,
				u.schoolId,
			);
			const pending = row.body as unknown as Proposal;
			await tx.document.delete({ where: { id: row.id } });
			if (!action.accept) return;
			check(pending.revision === revision);
			change =
				pending.action.op === "connect" && action.token
					? { ...pending.action, op: "credential", token: action.token }
					: pending.action;
		} else change = action;
		check(a.revision === revision);
		const { policy } = a;
		if (change.op === "grant") check(a.superAdmin, 403);
		else
			authorize(
				a.scopes,
				change.op === "credential"
					? { op: "connect", kind: change.kind, url: change.url }
					: change,
			);
		if (change.op === "member" || change.op === "grant") {
			const member = await tx.user.findFirst({
				where: {
					username: change.username,
					schoolId: u.schoolId,
					role: "TEACHER",
				},
			});
			check(member && member.id !== u.id, 403);
			const protectedMember = policy.grants.some((g) => g.id === member.id);
			check(a.superAdmin || !protectedMember, 403);
			if (change.op === "grant") {
				policy.grants = policy.grants.filter((g) => g.id !== member.id);
				if (change.scopes.length)
					policy.grants.push({
						id: member.id,
						scopes: [...new Set(change.scopes)],
					});
			} else {
				await tx.user.update({
					where: { id: member.id },
					data: { active: change.active },
				});
				if (!change.active)
					await tx.session.deleteMany({ where: { owner: member.id } });
			}
		} else if (change.op === "rename") {
			await tx.school.update({
				where: { id: u.schoolId },
				data: { name: change.name },
			});
		} else {
			const { kind } = change;
			policy.links = policy.links.filter((x) => x.kind !== kind);
			if (change.op !== "disconnect") {
				const url = destination(kind, change.url);
				const secret =
					change.op === "credential"
						? seal(change.token, JSON.stringify([u.schoolId, kind, url]))
						: undefined;
				check(secret || !["Feishu", "DingTalk", "Notion"].includes(kind), 422);
				policy.links.push({ kind, url, secret });
			}
		}
		if (a.row) await save(tx, a.row, policy);
		else
			await create(
				tx,
				a.school.adminId,
				"school-policy",
				policy,
				u.schoolId,
				undefined,
				a.key,
			);
		await audit(
			tx,
			u.id,
			u.schoolId,
			"school." + change.op,
			change.op === "credential" ? { kind: change.kind } : change,
		);
	});
	return traceView(u);
}

export async function recall(user: User, keyword: string, current: string) {
	const context = await contextFor(user);
	check(context.history, 403);
	const sessions = await db.document.findMany({
		where: { owner: user.id, kind: "session" },
		select: { id: true, body: true },
		orderBy: { created: "desc" },
		take: 50,
	});
	const active = sessions.filter(
		(row) => !(row.body as { deleted?: boolean }).deleted,
	);
	const recent = await db.document.findMany({
		where: {
			owner: user.id,
			kind: "message",
			id: { not: current },
			parent: { in: active.map((s) => s.id) },
		},
		select: { id: true, parent: true, body: true },
		orderBy: { created: "desc" },
		take: 200,
	});
	const matches = [];
	for (const row of recent) {
		const m = row.body as { role: string; schoolId?: string; content: string };
		if (
			m.role !== "user" ||
			m.schoolId !== user.schoolId ||
			/(?:api[ _-]?key|password|密钥|密鑰|密码|密碼|token|sk-)/i.test(m.content)
		)
			continue;
		const index = m.content.toLowerCase().indexOf(keyword.toLowerCase());
		if (index < 0) continue;
		matches.push({
			session: row.parent,
			message: row.id,
			quote: m.content.slice(Math.max(0, index - 120), index + 180),
		});
		if (matches.length === 5) break;
	}
	return { matches };
}

export function traceToolAllowed(
	name: string,
	scopes: string[],
	history: boolean,
) {
	if (name === "recall_chats") return history;
	if (name === "read_connector") return scopes.includes("connectors");
	if (name === "propose_school_change") return scopes.length > 0;
	return true;
}
