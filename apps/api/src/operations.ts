import { randomUUID } from "node:crypto";
import {
	createServer,
	type RequestListener,
	type ServerResponse,
} from "node:http";
import { setTimeout as sleep } from "node:timers/promises";

// A timed-out query can still be queued in Prisma. Keep sharing the failed
// result until it settles so a database outage cannot pile up more probes.
export function readiness(query: () => PromiseLike<unknown>, timeout = 2000) {
	let pending: Promise<boolean> | undefined;
	return () => {
		pending ??= new Promise<boolean>((resolve) => {
			const deadline = setTimeout(() => resolve(false), timeout);
			function finish(ok: boolean) {
				clearTimeout(deadline);
				pending = undefined;
				resolve(ok);
			}
			Promise.resolve()
				.then(query)
				.then(
					() => finish(true),
					() => finish(false),
				);
		});
		return pending;
	};
}

// A disconnected HTTP client does not cancel its approved upstream write.
let active = 0;
export async function trackOperation<T>(work: () => T): Promise<Awaited<T>> {
	active++;
	try {
		return await work();
	} finally {
		active--;
	}
}

export function managedServer(handler: RequestListener) {
	const open = new Set<ServerResponse>();
	let accepting = false;
	let stopping: Promise<boolean> | undefined;
	const server = createServer((req, res) => {
		if (!accepting) {
			const id = randomUUID();
			res.writeHead(503, {
				"Content-Type": "application/json",
				"Cache-Control": "no-store",
				Connection: "close",
			});
			res.end(
				JSON.stringify({
					ok: false,
					request_id: id,
					requestId: id,
					error: {
						code: "SERVICE_UNAVAILABLE",
						message: "服务未配置或暂不可用",
						retryable: false,
					},
				}),
			);
			return;
		}
		open.add(res);
		res.once("close", () => open.delete(res));
		handler(req, res);
	});

	async function drain(
		busy: () => boolean,
		disconnect: () => Promise<void>,
		timeout: number,
	) {
		accepting = false;
		let closed = false;
		server.close(() => {
			closed = true;
		});
		// Recheck streams whose headers may still be pending when SIGTERM arrives.
		const deadline = performance.now() + timeout;
		while (!closed || active || busy()) {
			if (performance.now() >= deadline) {
				server.closeAllConnections();
				return false;
			}
			for (const res of open) {
				if (
					String(res.getHeader("Content-Type")).startsWith("text/event-stream")
				) {
					res.shouldKeepAlive = false;
					res.end();
				}
			}
			server.closeIdleConnections();
			await sleep(25);
		}
		let timer: NodeJS.Timeout | undefined;
		try {
			return await Promise.race([
				disconnect().then(() => true),
				new Promise<false>((resolve) => {
					timer = setTimeout(
						() => resolve(false),
						Math.max(0, deadline - performance.now()),
					);
				}),
			]);
		} finally {
			clearTimeout(timer);
		}
	}

	return {
		server,
		ready() {
			if (!stopping) accepting = true;
		},
		stop(
			busy: () => boolean,
			disconnect: () => Promise<void>,
			timeout = 25000,
		) {
			stopping ??= drain(busy, disconnect, timeout);
			return stopping;
		},
	};
}
