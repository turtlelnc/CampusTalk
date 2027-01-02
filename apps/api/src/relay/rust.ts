import { readFile } from "node:fs/promises";
import {
	distance,
	rankPairs,
	type ConflictGroup,
	type RankedPair,
	type RankPairs,
} from "./optimize.js";
import { verifyParsed, type VerificationInput } from "./verification.js";

// Works from apps/api/src and the corresponding dist/apps/api/src tree, independent of cwd.
const root = new URL(import.meta.url.endsWith(".ts") ? "../../../../" : "../../../../../../../", import.meta.url);
export const wasmURL = new URL("target/wasm32-unknown-unknown/release/relay_compute.wasm", root);
const MAX_ROWS = 400;
const MAX_ITEMS = 128;
const MAX_LABELS = 4096;
const MAX_WORDS = 1 + MAX_ROWS * (2 + MAX_ITEMS);

export type Mode = "ts" | "shadow" | "rust";
type RustError = "unavailable" | "abi" | "bounds" | "malformed" | "invalid-limit" | "invalid-result" | "trap";
type Outcome = RustError | "shadow-match" | "mismatch" | "ts" | "rust";
export type Job = { body: VerificationInput; mode: Mode };
export type Result = { report: ReturnType<typeof verifyParsed>; outcome: Outcome };

class RankFailure extends Error {
	constructor(readonly code: RustError) {
		super(code);
	}
}

function encode(groups: ConflictGroup[], words: Uint32Array) {
	// Intern strings by exact JS equality, so Rust sees neither identifiers nor the rule.
	const labels = new Map<string, number>();
	let pos = 1;
	let rows = 0;
	let combinations = 0;
	for (const { fail, pass } of groups) {
		if (!fail.length || !pass.length) throw new RankFailure("malformed");
		rows += fail.length + pass.length;
		if (rows > MAX_ROWS) throw new RankFailure("bounds");
		combinations += fail.length * pass.length;
		words[pos++] = fail.length;
		words[pos++] = pass.length;
		for (const scenarios of [fail, pass]) {
			for (const { physical } of scenarios) {
				if (physical.length > MAX_ITEMS) throw new RankFailure("bounds");
				words[pos++] = physical.length;
				for (const item of physical) {
					let id = labels.get(item);
					if (id === undefined) {
						if (labels.size >= MAX_LABELS) throw new RankFailure("bounds");
						id = labels.size;
						labels.set(item, id);
					}
					words[pos++] = id;
				}
			}
		}
	}
	words[0] = labels.size;
	return { length: pos, combinations };
}

function precedes(a: RankedPair, b: RankedPair) {
	for (let i = 0; i < a.length; i++) {
		if (a[i] !== b[i]) return a[i] < b[i];
	}
	return false;
}

type WasmABI = {
	memory: WebAssembly.Memory;
	abi_version(): number;
	batch_capacity(): number;
	batch_ptr(): number;
	rank_pairs(length: number, limit: number): number;
};

export function bindRanker(wasm: WasmABI): RankPairs {
	if (
		!(wasm.memory instanceof WebAssembly.Memory) ||
		wasm.abi_version?.() !== 1 ||
		wasm.batch_capacity?.() !== MAX_WORDS ||
		typeof wasm.rank_pairs !== "function"
	)
		throw new RankFailure("abi");
	const ptr = wasm.batch_ptr?.();
	if (!Number.isSafeInteger(ptr) || ptr < 0 || ptr % 4 || ptr + 4 * MAX_WORDS > wasm.memory.buffer.byteLength)
		throw new RankFailure("abi");

	return (groups, limit) => {
		if (!Number.isInteger(limit) || limit < 1 || limit > 12) throw new RankFailure("invalid-limit");
		const { length, combinations } = encode(groups, new Uint32Array(wasm.memory.buffer, ptr, MAX_WORDS));
		const count = wasm.rank_pairs(length, limit);
		if (count === -1) throw new RankFailure("malformed");
		if (count === -2) throw new RankFailure("bounds");
		if (count === -3) throw new RankFailure("invalid-limit");
		if (count !== Math.min(limit, combinations)) throw new RankFailure("invalid-result");
		// Allocation inside Wasm may have detached the input view. Reopen after the call.
		const output = new Uint32Array(wasm.memory.buffer, ptr, count * 4);
		const pairs: RankedPair[] = [];
		for (let i = 0; i < output.length; i += 4) {
			const pair: RankedPair = [output[i], output[i + 1], output[i + 2], output[i + 3]];
			const [d, group, a, b] = pair;
			const abnormal = groups[group]?.fail[a];
			const normal = groups[group]?.pass[b];
			const previous = pairs.at(-1);
			if (
				!abnormal || !normal ||
				(previous && !precedes(previous, pair)) ||
				d !== distance(new Set(abnormal.physical), new Set(normal.physical))
			)
				throw new RankFailure("invalid-result");
			pairs.push(pair);
		}
		return pairs;
	};
}

export async function loadRustRanker() {
	const bytes = await readFile(wasmURL);
	const { instance } = await WebAssembly.instantiate(bytes, {});
	return bindRanker(instance.exports as unknown as WasmABI);
}

export async function runJob({ body, mode }: Job, load = loadRustRanker): Promise<Result> {
	if (mode === "ts") return { report: verifyParsed(body), outcome: "ts" };
	let rank: RankPairs;
	try {
		rank = await load();
	} catch (error) {
		return { report: verifyParsed(body), outcome: error instanceof RankFailure ? error.code : "unavailable" };
	}
	let outcome: Outcome = "rust";
	const report = verifyParsed(body, (groups, limit) => {
		let result: RankedPair[];
		try {
			result = rank(groups, limit);
		} catch (error) {
			outcome = error instanceof RankFailure ? error.code : "trap";
			return rankPairs(groups, limit);
		}
		if (mode === "rust") return result;
		const reference = rankPairs(groups, limit);
		outcome = JSON.stringify(reference) === JSON.stringify(result) ? "shadow-match" : "mismatch";
		return reference;
	});
	return { report, outcome };
}
