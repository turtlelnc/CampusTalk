import type { Prisma } from "@prisma/client";
import type { Request } from "express";
import { db, check, expose } from "../core.js";
import { pagination, snapshot } from "./routes.js";

// Retrieve at most one page at a time. A stable id tiebreaker is needed for
// rows inserted in the same MySQL timestamp tick. Never trust a foreign cursor.
export async function documentPage(
	req: Request,
	owner: string,
	kind: string,
	parent?: string,
) {
	const { cursor, limit } = pagination(req);
	const direction = parent ? "asc" : "desc";
	const where: Prisma.DocumentWhereInput = {
		owner,
		kind,
		parent,
		...(kind === "approval"
			? { body: { path: "$.status", equals: "pending" } }
			: {}),
	};
	let after: { created: Date; id: string } | undefined;
	if (cursor) {
		const anchor = await db.document.findFirst({
			where: { ...where, id: cursor },
			select: { id: true, created: true, body: true },
		});
		check(
			anchor &&
				anchor.id === cursor &&
				!(anchor.body as { deleted?: boolean }).deleted,
			400,
		);
		after = anchor;
	}
	const items: { id: string }[] = [];
	const cmp = parent ? "gt" : "lt";
	const take = limit + 1;
	while (items.length <= limit) {
		const rows = await db.document.findMany({
			where: {
				...where,
				...(after
					? {
							OR: [
								{ created: { [cmp]: after.created } },
								{ created: after.created, id: { [cmp]: after.id } },
							],
						}
					: {}),
			},
			take,
			omit: { bytes: true },
			orderBy: [{ created: direction }, { id: direction }],
		});
		for (const row of rows) {
			const body = row.body as { deleted?: boolean; title: string };
			if (body.deleted) continue;
			const item =
				kind === "space"
					? {
							id: row.id,
							name: body.title,
							title: body.title,
							revision: row.revision,
						}
					: parent
						? expose(row)
						: snapshot(row);
			items.push(item);
			if (items.length > limit) break;
		}
		if (rows.length < take) break;
		after = rows[rows.length - 1];
	}
	return {
		items: items.slice(0, limit),
		next_cursor: items.length > limit ? items[limit - 1].id : null,
	};
}
