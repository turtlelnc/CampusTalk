import { expirePending } from "./approval.js";
import { app } from "./app.js";
import { configure, endpoint } from "./provider.js";
import { recover } from "./runtime.js";
import { db } from "./core.js";
import { z } from "zod";
import { reconcile } from "./workbench.js";
const server = app();
for (const base of [process.env.MSH_BASE_URL, process.env.MC_BASE_URL])
	if (base) endpoint(base);
await configure();
await recover();
await expirePending();
function scheduleExpiry() {
	setTimeout(async () => {
		try {
			await expirePending();
		} catch {
			console.error("Approval expiry check failed");
		} finally {
			scheduleExpiry();
		}
	}, 30000).unref();
}
scheduleExpiry();
const port = z.coerce
	.number()
	.int()
	.min(1)
	.max(65535)
	.parse(process.env.PORT || 3001);
const http = server.listen(
	{ port, host: process.env.CT_SCHOOL_ID ? "127.0.0.1" : undefined },
	() => console.log("CampusTalk listening", port),
);
void reconcile().catch(() => console.error("Workbench reconciliation failed"));
for (const signal of ["SIGTERM", "SIGINT"])
	process.once(signal, () => http.close(() => void db.$disconnect()));
