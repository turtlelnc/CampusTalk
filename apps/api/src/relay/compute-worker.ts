import { parentPort } from "node:worker_threads";
import { loadRustRanker, runJob, type Job } from "./rust.js";

let cached: ReturnType<typeof loadRustRanker> | undefined;
const load = () => (cached ??= loadRustRanker());

parentPort?.on("message", async (job: Job) => {
	const result = await runJob(job, load);
	if (result.outcome === "trap" || result.outcome === "invalid-result") cached = undefined;
	parentPort?.postMessage(result);
});
