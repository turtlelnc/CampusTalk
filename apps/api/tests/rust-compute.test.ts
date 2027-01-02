import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { afterEach, describe, expect, test, vi } from "vitest";
import { all181, binaryRule3, binaryRules, first169, targetIds } from "../src/relay/cases.js";
import { verificationAsync } from "../src/relay/compute.js";
import {
	findCounterexamples,
	rankPairs,
	type ConflictGroup,
	type RankedPair,
} from "../src/relay/optimize.js";
import type { Scenario } from "../src/relay/rule.js";
import { bindRanker, loadRustRanker, runJob, wasmURL } from "../src/relay/rust.js";
import { verification } from "../src/relay/verification.js";

const rule = binaryRule3(targetIds());
const body = { rule };
const reference = verification(body);
const wasm = process.env.RELAY_REQUIRE_WASM === "1" || existsSync(wasmURL);

function row(physical: string[], truth: boolean): Scenario {
	return { id: "same", physical, truth, verify: null, scans: [] };
}

function exhaustive(groups: ConflictGroup[], limit: number) {
	// Deliberately independent oracle. Enumerate every candidate, then stable-sort and slice.
	const all: RankedPair[] = [];
	for (const [g, group] of groups.entries()) {
		for (const [i, a] of group.fail.entries()) {
			for (const [j, b] of group.pass.entries()) {
				const union = new Set([...a.physical, ...b.physical]);
				const diff = [...union].filter((x) => a.physical.includes(x) !== b.physical.includes(x));
				all.push([diff.length, g, i, j]);
			}
		}
	}
	return all.sort((a, b) => a[0] - b[0]).slice(0, limit);
}

afterEach(() => vi.unstubAllEnvs());

test("TS remains usable if the module is absent, traps or disagrees in shadow mode", async () => {
	const absent = vi.fn(async () => { throw new Error("missing file"); });
	const trap = async () => () => { throw new WebAssembly.RuntimeError("trap"); };
	const disagree = async () => () => [];
	expect(await runJob({ body, mode: "ts" }, absent)).toEqual({ report: reference, outcome: "ts" });
	expect(absent).not.toHaveBeenCalled();
	for (const mode of ["rust", "shadow"] as const) {
		expect(await runJob({ body, mode }, absent)).toEqual({ report: reference, outcome: "unavailable" });
		expect(await runJob({ body, mode }, trap)).toEqual({ report: reference, outcome: "trap" });
	}
	expect(await runJob({ body, mode: "shadow" }, disagree)).toEqual({ report: reference, outcome: "mismatch" });
});

test("reject incompatible modules and malformed, out-of-order or duplicate results", async () => {
	const memory = new WebAssembly.Memory({ initial: 4 });
	const abi = {
		memory,
		batch_ptr: () => 0,
		batch_capacity: () => 52001,
		abi_version: () => 1,
		rank_pairs: () => 0,
	};
	for (const change of [{ abi_version: () => 0 }, { batch_ptr: () => 1 }, { batch_capacity: () => 40 }]) {
		expect(() => bindRanker({ ...abi, ...change })).toThrow("abi");
	}
	for (const [count, words] of [
		[0, []],
		[12, [2, 0, 50, 0]],
		[12, [99, 0, 0, 0]],
		[12, [2, 0, 0, 0, 2, 0, 0, 0]],
		[12, [2, 0, 1, 0, 2, 0, 0, 0]],
	] as const) {
		const load = async () => bindRanker({
			...abi,
			rank_pairs() {
				new Uint32Array(memory.buffer).set(words);
				return count;
			},
		});
		expect(await runJob({ body, mode: "rust" }, load)).toEqual({ report: reference, outcome: "invalid-result" });
	}
});

test("worker keeps requests isolated, enforces the queue cap and rejects invalid input before dispatch", async () => {
	vi.stubEnv("RELAY_COMPUTE", "unknown");
	await expect(verificationAsync({ rule, customScenarios: Array(401).fill(row([], true)) })).rejects.toHaveProperty("issues");
	const jobs = Array.from({ length: 8 }, (_, i) => ({ rule, targetItems: targetIds(i + 1) }));
	const pending = jobs.map(verificationAsync);
	await expect(verificationAsync(body)).rejects.toMatchObject({ status: 429, code: "RATE_LIMITED" });
	expect(await Promise.all(pending)).toEqual(jobs.map(verification));
	expect(await verificationAsync(body)).toEqual(reference);
});

describe.runIf(wasm)("Rust/Wasm parity", () => {
	test("all four rules, both scenario sets and variable targets match including every returned field", async () => {
		const rank = await loadRustRanker();
		for (const n of [1, 3, 12, 17, 64]) {
			const ids = targetIds(n);
			for (const r of Object.values(binaryRules(ids))) {
				for (const items of [first169(ids), all181(ids)]) {
					expect(findCounterexamples(r, items, 12, rank)).toEqual(findCounterexamples(r, items, 12));
				}
			}
		}
		for (const mode of ["shadow", "rust"] as const) {
			expect(await runJob({ body, mode })).toEqual({
				report: reference, outcome: mode === "shadow" ? "shadow-match" : "rust",
			});
		}
	});

	test("seeded random groups match exhaustive ranking and ignore item order and multiplicity", async () => {
		const rank = await loadRustRanker();
		let seed = 27010203;
		function sample(n: number) {
			seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
			return Math.floor(seed / 4294967296 * n);
		}
		const labels = ["", "零", "a,b", "a", "b", "\u0000", "🎓", "e\u0301", "é", "__proto__", "\ud800", ...targetIds(100)];
		const rows = (truth: boolean) => Array.from({ length: 1 + sample(7) }, () =>
			row(Array.from({ length: sample(15) }, () => labels[sample(labels.length)]), truth));
		for (let i = 0; i < 250; i++) {
			const groups = Array.from({ length: sample(6) }, () => ({ fail: rows(false), pass: rows(true) }));
			const limit = 1 + sample(12);
			const expected = exhaustive(groups, limit);
			expect(rankPairs(groups, limit)).toEqual(expected);
			expect(rank(groups, limit)).toEqual(expected);
			for (const group of groups) {
				for (const s of [...group.fail, ...group.pass]) {
					s.physical = [...s.physical, ...s.physical].reverse();
				}
			}
			expect(rank(groups, limit)).toEqual(expected);
		}
	});

	test("40,000 candidates, 4,096 labels and unsigned bit boundaries stay exact", async () => {
		const rank = await loadRustRanker();
		const rows = (truth: boolean) => Array.from({ length: 200 }, (_, i) => row(
			Array.from({ length: 128 }, (_, j) => String((i * 128 + j) % 4096)), truth));
		const dense = [{ fail: rows(false), pass: rows(true) }];
		const short = (rows: Scenario[]) => rows.map((s) => row(s.physical.slice(0, 3), s.truth));
		const sample = [{ fail: short(dense[0].fail), pass: short(dense[0].pass) }];
		expect(rank(sample, 12)).toEqual(exhaustive(sample, 12));
		expect(rank(dense, 12)).toEqual(rankPairs(dense, 12));
		dense[0].pass[0].physical[0] = "new-label";
		expect(() => rank(dense, 12)).toThrow("bounds");
		expect(() => rank([], 0)).toThrow("invalid-limit");
		expect(() => rank([], 13)).toThrow("invalid-limit");
		expect(() => rank([{ fail: Array(400).fill(row([], false)), pass: [row([], true)] }], 1)).toThrow("bounds");
		const custom = { rule, customScenarios: [row(targetIds(129), true), row(targetIds(129), false)] };
		expect(await runJob({ body: custom, mode: "rust" })).toEqual({
			report: verification(custom), outcome: "bounds",
		});
	});

	test("the compiled module imports nothing and returns errors for malformed inputs without poisoning later calls", async () => {
		const { instance, module } = await WebAssembly.instantiate(await readFile(wasmURL), {});
		expect(WebAssembly.Module.imports(module)).toEqual([]);
		const abi = instance.exports as unknown as Parameters<typeof bindRanker>[0];
		const rank = bindRanker(abi);
		const input = new Uint32Array(abi.memory.buffer, abi.batch_ptr(), abi.batch_capacity());
		input.set([0, 1, 1, 0, 1, 0]);
		expect(abi.rank_pairs(6, 1)).toBe(-1);
		expect(abi.rank_pairs(0xffffffff, 1)).toBe(-2);
		expect(abi.rank_pairs(1, 0)).toBe(-3);
		expect(rank([{ fail: [row(["a"], false)], pass: [row(["b"], true)] }], 1)).toEqual([[2, 0, 0, 0]]);
	});
});
