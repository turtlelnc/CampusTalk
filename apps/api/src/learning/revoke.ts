import { audit, type Tx } from "../core.js";

// Revoke family links and record one audit entry per link. Callers must hold
// the class lock so membership, invitations and publications stay serialized.
export async function revokeFamilyLinks(
	tx: Tx,
	actorId: string,
	classId: string,
	studentId: string,
	reason: string,
) {
	const links = await tx.familyLink.findMany({
		where: { classId, studentId, state: { in: ["active", "invited"] } },
		select: { id: true, revision: true, state: true },
		orderBy: { id: "asc" },
	});
	for (const link of links) {
		const updated = await tx.familyLink.update({
			where: { id: link.id, revision: link.revision },
			data: { state: "revoked", tokenHash: null, revision: { increment: 1 } },
			select: { revision: true },
		});
		await audit(tx, actorId, link.id, "family.revoked", {
			classId,
			studentId,
			reason,
			from: link.state,
			previousRevision: link.revision,
			revision: updated.revision,
		});
	}
	return links.length;
}
