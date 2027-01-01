// Run after pnpm build. Offline, deterministic workload, no database access.
import { strict as assert } from "node:assert";
import { performance } from "node:perf_hooks";
const started = performance.now();
const base = new URL("../apps/api/dist/apps/api/src/relay/", import.meta.url);
const { targetIds, binaryRule3, all181 } = await import(new URL("cases.js", base));
const { verdict, metrics } = await import(new URL("rule.js", base));
const { findCounterexamples } = await import(new URL("optimize.js", base));
const importMs = performance.now() - started;
const scenarios = all181(), rule = binaryRule3(targetIds());
const batch = () => ({
  result: metrics(rule, scenarios),
  pairs: findCounterexamples(rule, scenarios, 12).pairs.length,
});
const sample = batch();
assert.equal(sample.result.misplace, 12);
assert.equal(sample.result.total, 181);
function measure(name, run, samples, repetitions) {
  for (let i = 0; i < 20; i++) run();
  const cpu = process.cpuUsage(), start = performance.now(), durations = [];
  for (let i = 0; i < samples; i++) {
    const t = performance.now();
    for (let j = 0; j < repetitions; j++) run();
    durations.push((performance.now() - t) / repetitions);
  }
  const seconds = (performance.now() - start) / 1000;
  const {user, system} = process.cpuUsage(cpu);
  durations.sort((a,b)=>a-b);
  const quantile = q => durations[Math.ceil(q * samples)-1];
  return { name, samples, repetitions, seconds, p50_ms:quantile(.5),
    p95_ms:quantile(.95), per_second:samples*repetitions/seconds,
    cpu_ms:(user+system)/1000, rss_peak_kib:process.resourceUsage().maxRSS,
    heap_bytes:process.memoryUsage().heapUsed };
}
console.log(JSON.stringify({ node: process.version, arch:process.arch, importMs, sample,
  results:[
    measure("single", () => verdict(rule, scenarios[0]), 200, 1000),
    measure("classification-and-pairs",batch,500,1)
  ]
}, null, 2));
