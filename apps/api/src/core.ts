import {
	createHash,
	randomUUID,
	randomBytes,
	scrypt,
	timingSafeEqual,
	createCipheriv,
	createDecipheriv,
	createHmac,
} from "node:crypto";
import { promisify } from "node:util";
import {
	PrismaClient,
	type Prisma,
	type User,
	type Document,
} from "@prisma/client";
import { z } from "zod";
import { safeAssistantText } from "./public-content.js";
export const db = new PrismaClient();
export type Tx = Prisma.TransactionClient;
export const uid = () => randomUUID() as string;
export const hash = (data: unknown) =>
	createHash("sha256").update(JSON.stringify(data)).digest("hex");
export const json = (data: unknown): Prisma.InputJsonValue =>
	JSON.parse(JSON.stringify(data));
export class Failure extends Error {
	constructor(
		public status: number,
		public code: string,
	) {
		super(code);
	}
}
export function check(
	condition: unknown,
	status = 409,
	code = (
		{
			400: "INVALID_REQUEST",
			401: "UNAUTHENTICATED",
			403: "PERMISSION_DENIED",
			404: "NOT_FOUND",
			409: "CONFLICT",
			410: "EVENT_HISTORY_EXPIRED",
			422: "VALIDATION_FAILED",
			429: "RATE_LIMITED",
			502: "PROVIDER_ERROR",
			503: "SERVICE_UNAVAILABLE",
			504: "TIMEOUT",
		} as Record<number, string>
	)[status],
): asserts condition {
	if (!condition) throw new Failure(status, code);
}
export const secrets = () =>
	z
		.object({
			APP_SECRET: z.string().min(32),
			ENCRYPTION_KEY: z.string().regex(/^[0-9a-f]{64}$/i),
			DATABASE_URL: z.string().startsWith("mysql://"),
			FRONTEND_ORIGIN: z.url(),
		})
		.parse(process.env);
export const digest = (raw: string) =>
	createHmac("sha256", secrets().APP_SECRET).update(raw).digest("hex");
export function seal(value: string, aad: string) {
	const iv = randomBytes(12),
		cipher = createCipheriv(
			"aes-256-gcm",
			Buffer.from(secrets().ENCRYPTION_KEY, "hex"),
			iv,
		);
	cipher.setAAD(Buffer.from(aad));
	return Buffer.concat([
		iv,
		cipher.update(value),
		cipher.final(),
		cipher.getAuthTag(),
	]).toString("base64");
}
export function open(value: string, aad: string) {
	const b = Buffer.from(value, "base64"),
		cipher = createDecipheriv(
			"aes-256-gcm",
			Buffer.from(secrets().ENCRYPTION_KEY, "hex"),
			b.subarray(0, 12),
		);
	cipher.setAAD(Buffer.from(aad));
	cipher.setAuthTag(b.subarray(-16));
	return Buffer.concat([
		cipher.update(b.subarray(12, -16)),
		cipher.final(),
	]).toString();
}
export async function password(
	raw: string,
	salt = randomBytes(16).toString("hex"),
) {
	return `${salt}.${((await promisify(scrypt)(raw, salt, 64)) as Buffer).toString("hex")}`;
}
export async function authenticate(username: string, raw: string) {
	const user = await db.user.findUnique({ where: { username } });
	const candidate = await password(raw, user?.password.split(".")[0]);
	check(
		user?.active &&
			user.password.length === candidate.length &&
			timingSafeEqual(Buffer.from(candidate), Buffer.from(user.password)),
		401,
	);
	return user;
}
const basic = ["tasks:create", "tasks:read:own", "reports:read"];
const staff = [
	"economy:read",
	...basic,
	"homework:read",
	"homework:draft",
	"homework:publish",
	"moralscore:read",
	"reports:export",
];
export function permissions(role: string) {
	return (
		(
			{
				PARENT: ["family:read:bound"],
				STUDENT: [...basic, "learning:read:own"],
				TEACHER: staff,
				SCHOOL_ADMIN: [...staff, "integrations:manage"],
				SYSTEM_ADMIN: [...basic, "integrations:manage"],
			} as Record<string, string[]>
		)[role] ?? []
	);
}
export function permit(user: User, ...required: string[]) {
	check(
		user.active && required.every((p) => permissions(user.role).includes(p)),
		403,
	);
}
export const audit = (
	tx: Tx,
	owner: string,
	target: string,
	action: string,
	details: unknown = {},
) =>
	tx.audit.create({ data: { owner, target, action, details: json(details) } });
export async function get(
	tx: Tx,
	owner: string,
	kind: string,
	id: string,
	parent?: string,
) {
	const row = await tx.document.findFirst({
		where: { owner, kind, id, parent },
	});
	check(row && row.id === id, 404);
	return row;
}
// Scan lightweight references in stable key order. Callers recheck the row
// under lock before a state transition. No payloads or attachments are retained.
export async function* documentRefs(where: Prisma.DocumentWhereInput) {
	let cursor: string | undefined;
	for (;;) {
		const rows: Pick<Document, "id" | "owner" | "parent">[] =
			await db.document.findMany({
				where: { AND: [where, cursor ? { id: { gt: cursor } } : {}] },
				select: { id: true, owner: true, parent: true },
				orderBy: { id: "asc" },
				take: 50,
			});
		yield* rows;
		if (rows.length < 50) break;
		cursor = rows[rows.length - 1].id;
	}
}

export async function lockDocument(tx: Tx, owner: string, id: string) {
	await tx.$queryRaw`SELECT id FROM Document WHERE id = ${id} AND owner = ${owner} FOR UPDATE`;
}

export const create = (
	tx: Tx,
	owner: string,
	kind: string,
	body: unknown,
	parent = "",
	id = uid(),
	dedupe?: string,
) =>
	tx.document.create({
		data: { id, owner, kind, parent, body: json(body), dedupe },
	});
export async function save(tx: Tx, row: Document, body: unknown) {
	const r = await tx.document.updateMany({
		where: { id: row.id, owner: row.owner, revision: row.revision },
		data: { body: json(body), revision: { increment: 1 } },
	});
	check(r.count === 1);
	row.revision++;
	row.body = json(body) as Prisma.JsonValue;
}
export const expose = (row: Omit<Document, "bytes">) => {
	const body = row.body as object;
	const message = body as { role?: unknown; content?: unknown };
	return {
		...body,
		...(row.kind === "message" &&
		message.role === "assistant" &&
		typeof message.content === "string"
			? { content: safeAssistantText(message.content) }
			: {}),
		id: row.id,
		revision: row.revision,
	};
};
export async function list(
	tx: Tx,
	owner: string,
	kind: string,
	parent?: string,
) {
	return tx.document.findMany({
		where: { owner, kind, parent },
		orderBy: [{ created: "asc" }, { id: "asc" }],
		omit: { bytes: true },
	});
}
