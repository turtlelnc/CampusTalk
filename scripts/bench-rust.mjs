// Offline. Build the API and the locked Wasm artifact first. All values are synthetic.
import assert from "node:assert/strict";
import { channel } from "node:diagnostics_channel";
import { stat } from "node:fs/promises";
import { hardware, load } from "./capacity-harness.mjs";

const start = performance.now();
const { all181, binaryRule3, targetIds } = await load("relay/cases");
const { findCounterexamples, rankPairs } = await load("relay/optimize");
const { verification } = await load("relay/verification");
const { verificationAsync } = await load("relay/compute");
const { loadRustRanker, wasmURL } = await load("relay/rust");
const imported = performance.now();
const rankRust = await loadRustRanker();
const loaded = performance.now();

const rule = binaryRule3(targetIds());
const dense = Array.from({ length: 400 }, (_, i) => ({
  id: String(i),
  scans: [],
  physical: Array.from({ length: 32 }, (_, j) => String((i + j) % 64)),
  truth: i % 2 === 0,
  verify: null,
}));

let last;
channel("campustalk.relay.compute").subscribe((event) => { last = event; });
const ms = (time) => Number(time.toFixed(4));

async function worker(input, mode) {
  process.env.RELAY_COMPUTE = mode;
  last = undefined;
  const result = await verificationAsync(input);
  // A silent fallback would turn the Rust measurement into another TS run.
  assert.equal(last?.outcome, mode === "shadow" ? "shadow-match" : mode);
  return result;
}

const cold = { import_ms: ms(imported - start), wasm_load_ms: ms(loaded - imported) };
for (const mode of ["ts", "shadow"]) {
  const t = performance.now();
  const report = await worker({ rule }, mode);
  cold["first_worker_" + mode + "_ms"] = ms(performance.now() - t);
  assert.equal(report.metrics.misplace, 12);
}

async function measure(run, samples) {
  for (let i = 0; i < 5; i++) await run();
  const times = [];
  const cpu = process.cpuUsage();
  const t0 = performance.now();
  for (let i = 0; i < samples; i++) {
    const t = performance.now();
    await run();
    times.push(performance.now() - t);
  }
  const elapsed = performance.now() - t0;
  const used = process.cpuUsage(cpu);
  times.sort((a, b) => a - b);
  const quantile = (q) => ms(times[Math.ceil(q * times.length) - 1]);
  return {
    p50_ms: quantile(0.5), p95_ms: quantile(0.95),
    cpu_ms_per_call: ms((used.user + used.system) / 1000 / samples),
    calls_per_second: ms(samples * 1000 / elapsed),
  };
}

const results = [];
for (const [name, input, samples] of [
  ["default", { rule }, 100],
  ["dense", { rule, customScenarios: dense }, 50],
]) {
  const scenarios = input.customScenarios ?? all181();
  const inputBytes = Buffer.byteLength(JSON.stringify(input));
  assert(inputBytes < 128 * 1024);
  let conflicts;
  findCounterexamples(rule, scenarios, 12, (groups) => {
    conflicts = groups;
    return [];
  });
  const pairs = conflicts.reduce((n, g) => n + g.fail.length * g.pass.length, 0);
  const result = { name, scenarios: scenarios.length, pairs, input_bytes: inputBytes, samples };
  const ts = () => rankPairs(conflicts, 12);
  const rust = () => rankRust(conflicts, 12);
  assert.deepEqual(rust(), ts());
  result.rank_ts = await measure(ts, samples);
  result.rank_wasm_including_bridge = await measure(rust, samples);
  const baseline = verification(input);
  for (const mode of ["ts", "shadow", "rust"]) {
    assert.deepEqual(await worker(input, mode), baseline);
    result["worker_" + mode] = await measure(() => worker(input, mode), samples);
  }
  results.push(result);
}

console.log(JSON.stringify({
  hardware: hardware(), wasm_bytes: (await stat(wasmURL)).size, cold, results,
  process_peak_rss_kib: process.resourceUsage().maxRSS,
}, null, 2));
