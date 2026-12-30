import { type Routes, ok } from "./routes.js";
import multer from "multer";
import { db, check, json, get, expose } from "../core.js";

export function filesRoutes({ route, router }: Routes) {
	router.post(
		"/files",
		multer({ limits: { fileSize: 2097152, files: 1, fields: 0 } }).single(
			"file",
		),
		async (req, res) => {
			check(req.file, 422);
			const row = await db.document.create({
				data: {
					owner: res.locals.user.id,
					kind: "file",
					bytes: new Uint8Array(req.file.buffer),
					body: json({ name: req.file.originalname, size: req.file.size }),
				},
			});
			ok(res, expose(row));
		},
	);
	route("get", "/files/:id", async (u, id) =>
		expose(await get(db, u.id, "file", id)),
	);
	route("get", "/files/:id/content", async (u, id, _req, res) => {
		const row = await get(db, u.id, "file", id);
		check(row.bytes, 404);
		res
			.attachment(`${id}.bin`)
			.type("application/octet-stream")
			.send(Buffer.from(row.bytes));
	});
	route("delete", "/files/:id", async (u, id) => {
		const r = await get(db, u.id, "file", id);
		await db.document.delete({ where: { id: r.id } });
		return {};
	});
}
