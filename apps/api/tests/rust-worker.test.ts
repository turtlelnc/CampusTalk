import { EventEmitter } from "node:events";
import { afterEach, expect, test, vi } from "vitest";
import { binaryRule3, targetIds } from "../src/relay/cases.js";
import { verificationAsync } from "../src/relay/compute.js";
import type { Job } from "../src/relay/rust.js";
import { verification } from "../src/relay/verification.js";

const body = { rule: binaryRule3(targetIds()) };
const sent: string[] = [];
const stopped = vi.fn();
let failure: "hang" | "exit" | "error" | "none";
let spawnFailures = 0;

vi.mock("node:worker_threads", () => ({
	Worker: class extends EventEmitter {
		constructor() {
			super();
			if (spawnFailures > 0) {
				spawnFailures--;
				throw new Error("spawn failed");
			}
		}
		ref() {}
		unref() {}
		terminate = stopped;
		postMessage({ mode }: Job) {
			sent.push(mode);
			if (failure === "hang") return;
			if (failure === "none") {
				this.emit("message", { report: verification(body), outcome: "ts" });
				return;
			}
			const event = failure;
			failure = "none";
			this.emit(event, event === "exit" ? 1 : new Error("worker stopped"));
		}
	},
}));

afterEach(() => {
	sent.length = 0;
	stopped.mockClear();
	spawnFailures = 0;
	vi.unstubAllEnvs();
	vi.useRealTimers();
});

test.each(["exit", "error"] as const)("a worker %s triggers one isolated TS retry", async (event) => {
	failure = event;
	vi.useFakeTimers();
	vi.stubEnv("RELAY_COMPUTE", "rust");
	expect(await verificationAsync(body)).toEqual(verification(body));
	expect(sent).toEqual(["rust", "ts"]);
	expect(stopped).not.toHaveBeenCalled(); // the first worker has already exited
	await vi.advanceTimersByTimeAsync(15_001);
	expect(stopped).toHaveBeenCalledTimes(1);
});

test("a hung worker and its one fallback are both terminated, stale queued work gets a retryable error", async () => {
	failure = "hang";
	vi.useFakeTimers();
	vi.stubEnv("RELAY_COMPUTE", "shadow");
	const timeout = expect(verificationAsync(body)).rejects.toMatchObject({ status: 504, code: "TIMEOUT" });
	const stale = expect(verificationAsync(body)).rejects.toMatchObject({ status: 429, code: "RATE_LIMITED" });
	await vi.advanceTimersByTimeAsync(10_001);
	await Promise.all([timeout, stale]);
	expect(sent).toEqual(["shadow", "ts"]);
	expect(stopped).toHaveBeenCalledTimes(2);
});

test("worker failure in TS mode is a bounded service error, with no synchronous retry", async () => {
	failure = "error";
	vi.stubEnv("RELAY_COMPUTE", "ts");
	await expect(verificationAsync(body)).rejects.toMatchObject({ status: 503, code: "SERVICE_UNAVAILABLE" });
	expect(sent).toEqual(["ts"]);
});

test("worker construction failure returns a sanitized 503 and retries TS once", async () => {
	vi.useFakeTimers();
	failure = "none";
	vi.stubEnv("RELAY_COMPUTE", "rust");
	spawnFailures = 1;
	expect(await verificationAsync(body)).toEqual(verification(body));
	expect(sent).toEqual(["ts"]);
	await vi.advanceTimersByTimeAsync(15_001);
	sent.length = 0;
	spawnFailures = 2;
	await expect(verificationAsync(body)).rejects.toMatchObject({ status: 503, code: "SERVICE_UNAVAILABLE" });
	expect(sent).toEqual([]);
	spawnFailures = 1;
	vi.stubEnv("RELAY_COMPUTE", "ts");
	await expect(verificationAsync(body)).rejects.toMatchObject({ status: 503, code: "SERVICE_UNAVAILABLE" });
	expect(sent).toEqual([]);
});
