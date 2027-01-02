import { once } from "node:events";
import { ConfigurationError, serverSettings } from "./operations-config.js";
import { managedServer, trackOperation } from "./operations.js";

let phase = "configuration";
try {
	const settings = serverSettings(process.env);
	// Set limits before core.ts creates the one shared PrismaClient.
	process.env.DATABASE_URL = settings.databaseUrl;
	const { app } = await import("./app.js");
	const { db } = await import("./core.js");
	const { configure, endpoint } = await import("./provider.js");
	const { hasRunningTasks, recover } = await import("./runtime.js");
	const { expirePending } = await import("./approval.js");
	const { reconcile } = await import("./workbench.js");
	for (const base of [process.env.MSH_BASE_URL, process.env.MC_BASE_URL])
		if (base) endpoint(base);

	const service = managedServer(app());
	let stopping = false;
	let expiry: NodeJS.Timeout | undefined;
	function scheduleExpiry() {
		if (stopping) return;
		expiry = setTimeout(() => {
			void trackOperation(expirePending)
				.catch(() => console.error("Approval expiry check failed"))
				.finally(scheduleExpiry);
		}, 30000).unref();
	}

	// Bind before recovery. A duplicate launch on this port must not interrupt
	// the active instance's tasks. No requests are admitted before ready().
	phase = "listen";
	service.server.listen({ port: settings.port, host: settings.host });
	await once(service.server, "listening");
	function stop() {
		if (stopping) return;
		stopping = true;
		clearTimeout(expiry);
		console.log("CampusTalk draining");
		void service
			.stop(hasRunningTasks, () => db.$disconnect())
			.then((clean) => {
				if (clean) return;
				console.error(
					"Shutdown deadline exceeded. Check interrupted operations on restart.",
				);
				process.exit(1);
			})
			.catch(() => {
				console.error("Shutdown failed");
				process.exit(1);
			});
	}
	process.on("SIGTERM", stop);
	process.on("SIGINT", stop);

	await trackOperation(async () => {
		phase = "provider configuration";
		await configure();
		if (stopping) return;
		phase = "task recovery";
		await recover();
		if (stopping) return;
		phase = "approval expiry";
		await expirePending();
	});
	if (!stopping) {
		scheduleExpiry();
		service.ready();
		console.log("CampusTalk listening", settings.port);
		if (process.env.MSH_BRIDGE_KEY || process.env.MC_BRIDGE_KEY)
			void trackOperation(reconcile).catch(() =>
				console.error("Workbench reconciliation failed"),
			);
	}
} catch (error) {
	console.error(
		"CampusTalk startup failed",
		error instanceof ConfigurationError ? error.message : phase,
	);
	process.exit(1);
}
