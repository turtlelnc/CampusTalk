import { channel } from "node:diagnostics_channel";
import { tmpdir } from "node:os";
import { Worker } from "node:worker_threads";
import { Failure } from "../core.js";
import { verifyInput } from "./contracts.js";
import type { Job, Result } from "./rust.js";

const telemetry = channel("campustalk.relay.compute");
const MAX_PENDING = 8;
const TIMEOUT_MS = 5_000;
const IDLE_MS = 15_000;

// One active computation, a short bounded FIFO and no service at startup.
// The worker never inherits the API's environment or application CLI flags.
let worker: Worker | undefined;
let idle: NodeJS.Timeout | undefined;
let pending = 0;
let tail = Promise.resolve();

function createWorker() {
	try {
		const source = import.meta.url.endsWith(".ts");
		const url = new URL(source ? "./compute-worker.ts" : "./compute-worker.js", import.meta.url);
		// The source-mode tsx loader needs a real temporary directory for its
		// cache. Production compiled workers keep a completely empty environment.
		const temp = tmpdir();
		const thread = new Worker(url, {
			execArgv: source ? ["--import", import.meta.resolve("tsx/esm")] : [],
			env: source ? { TEMP: temp, TMP: temp } : {},
			resourceLimits: { maxOldGenerationSizeMb: 128 },
		});
		const forget = () => {
			if (worker === thread) worker = undefined;
		};
		thread.on("error", forget);
		thread.on("exit", forget);
		return thread;
	} catch {
		throw new Failure(503, "SERVICE_UNAVAILABLE");
	}
}

function stop() {
	const current = worker;
	worker = undefined;
	void current?.terminate();
}

function execute(job: Job): Promise<Result> {
	clearTimeout(idle);
	worker ??= createWorker();
	const current = worker;
	return new Promise<Result>((resolve, reject) => {
		const timeout = setTimeout(() => fail(504), TIMEOUT_MS);
		function finish() {
			clearTimeout(timeout);
			current.off("message", complete);
			current.off("error", failed);
			current.off("exit", failed);
		}
		function complete(result: Result) {
			finish();
			idle = setTimeout(stop, IDLE_MS).unref();
			current.unref();
			resolve(result);
		}
		function fail(status: number) {
			finish();
			stop();
			reject(new Failure(status, status === 504 ? "TIMEOUT" : "SERVICE_UNAVAILABLE"));
		}
		const failed = () => fail(503);
		current.once("message", complete);
		current.once("error", failed);
		current.once("exit", failed);
		current.ref();
		try {
			current.postMessage(job);
		} catch {
			failed();
		}
	});
}

async function compute(job: Job, queued: number) {
	const start = performance.now();
	if (start - queued > TIMEOUT_MS) throw new Failure(429, "RATE_LIMITED");
	try {
		const { report, outcome } = await execute(job);
		telemetry.publish({ mode: job.mode, outcome, durationMs: performance.now() - start });
		return report;
	} catch (error) {
		// Even a hung or crashed module gets at most one retry, on a fresh TS worker.
		if (job.mode === "ts") throw error;
		telemetry.publish({ mode: job.mode, outcome: "worker-failed", durationMs: performance.now() - start });
		return (await execute({ ...job, mode: "ts" })).report;
	}
}

export async function verificationAsync(input: unknown) {
	if (pending >= MAX_PENDING) throw new Failure(429, "RATE_LIMITED");
	const body = verifyInput.parse(input);
	const mode = process.env.RELAY_COMPUTE;
	const job: Job = { body, mode: mode === "rust" || mode === "shadow" ? mode : "ts" };
	pending++;
	const queued = performance.now();
	const result = tail.then(() => compute(job, queued));
	const done = () => { pending--; };
	tail = result.then(done, done);
	return result;
}
