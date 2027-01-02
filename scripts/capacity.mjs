// After pnpm build, use node scripts/capacity.mjs with a disposable loopback
// database. See docs/capacity.md for the workload, fixtures and interpretation.
import { strict as assert } from "node:assert";
import { checkProfile, failed, hardware, integer, withFixture } from "./capacity-harness.mjs";

const round = (n) => Math.round(n * 100) / 100;
function summary(attempts, failures) {
  attempts.sort((a, b) => a - b);
  const rank = (p) => attempts[Math.ceil(p * attempts.length) - 1];
  const success = (attempts.length - failures) / attempts.length;
  return {
    requests: attempts.length, failures, success_rate: Number(success.toFixed(6)),
    p50_ms: round(rank(.50)), p95_ms: round(rank(.95)), p99_ms: round(rank(.99)),
    meets_target: rank(.95) <= 300 && success >= .999,
  };
}

async function benchmark({ db, host, actor, request, metrics }) {
  const concurrency = integer("CT_CAPACITY_CLIENTS", 8, 64);
  const seconds = integer("CT_CAPACITY_SECONDS", 60, 3600);
  const classroom = await db.classRoom.create({
    data: { schoolId: actor.schoolId, createdBy: actor.id, name: "Capacity fixture" },
  });
  const classId = classroom.id;
  const users = Array.from({ length: 29 }, (_, i) => ({
    username: "fixture_" + actor.id + "_" + i, role: "STUDENT", active: true,
    schoolId: actor.schoolId, password: actor.password,
  }));
  await db.user.createMany({ data: users });
  const roster = await db.user.findMany({ where: { schoolId: actor.schoolId }, select: { id: true } });
  assert.equal(roster.length, 30);
  await db.classMember.createMany({ data: roster.map(({ id }) => ({
    classId, userId: id, role: id === actor.id ? "SUBJECT_TEACHER" : "MEMBER",
  })) });
  await db.relayTask.createMany({ data: Array.from({ length: 60 }, (_, i) => ({
    classId, schoolId: actor.schoolId, createdBy: actor.id,
    status: "draft", template: "equipment-return", title: "Fixture " + i,
    payload: { notes: "x".repeat(256), evidence: [] },
  })) });
  // Same task size and page as bench-pages.mjs. Keep the generated rows for inspection.
  await db.document.createMany({ data: Array.from({ length: 500 }, (_, i) => ({
    owner: actor.id, kind: "task", body: {
      session_id: "fixture", model_id: "fixture", seq: 0, status: "completed",
      artifacts: [], summary: "fixture " + i, detail: "a".repeat(2048),
    },
  })) });
  const clients = [];
  for (let i = 0; i < concurrency; i++) {
    const res = await request("sessions", { method: "POST", body: JSON.stringify({ title: "Fixture" }) });
    assert.equal(res.status, 200);
    clients.push((await res.json()).data);
  }
  const endpoints = [
    ["GET auth/me", "auth/me", (d) => d.id === actor.id],
    ["GET classes", "classes", (d) => d.length === 1 && d[0].id === classId],
    ["GET class", "classes/" + classId, (d) => d.id === classId && d.members.length === 30],
    ["GET economy", "classes/" + classId + "/economy", (d) => d.opportunities.length === 1 && d.opportunities[0].count === 60 && d.verified === null],
    ["GET duties", "classes/" + classId + "/tasks", (d) => d.length === 60 && d.every((t) => t.classId === classId)],
    ["GET tasks", "tasks?limit=20", (d) => d.items.length === 20 && d.next_cursor],
    ["PATCH session", null, (d, c) => d.id === c.id && d.revision === c.revision + 1],
  ];
  const samples = endpoints.map(() => ({ times: [], failures: 0 }));
  const errors = {};
  async function execute(client, index, warmup) {
    const [, path, validate] = endpoints[index];
    const start = performance.now();
    let failure;
    try {
      const res = path ? await request(path) : await request("sessions/" + client.id, {
        method: "PATCH",
        body: JSON.stringify({ title: "Fixture " + client.revision, expected_revision: client.revision }),
      });
      const body = await res.json();
      if (res.status !== 200) failure = String(res.status);
      else if (!body.ok || !validate(body.data, client)) failure = "invalid_response";
      else if (!path) client.revision = body.data.revision;
    } catch (error) {
      failure = error.name === "TimeoutError" ? "timeout" : "transport_or_decode";
    }
    if (warmup) { assert(!failure, "Warm-up failed"); return; }
    samples[index].times.push(performance.now() - start);
    if (failure) {
      samples[index].failures++;
      errors[failure] = (errors[failure] ?? 0) + 1;
    }
  }

  await Promise.all(clients.map(async (client, i) => {
    for (let j = 0; j < endpoints.length * 2; j++)
      await execute(client, (i + j) % endpoints.length, true);
  }));
  const before = await metrics();
  const readings = [before];
  let sampling = Promise.resolve();
  const timer = setInterval(() => {
    sampling = sampling.then(async () => readings.push(await metrics()));
  }, 1000);
  const start = performance.now();
  try {
    await Promise.all(clients.map(async (client, i) => {
      while (performance.now() - start < seconds * 1000)
        await execute(client, i++ % endpoints.length, false);
    }));
  } finally { clearInterval(timer); }
  const elapsed = performance.now() - start;
  await sampling;
  const after = await metrics();
  readings.push(after);
  const peak = (key) => Math.max(...readings.map((r) => r[key]));
  const combined = summary(samples.flatMap((s) => s.times), samples.reduce((n, s) => n + s.failures, 0));
  const results = Object.fromEntries(endpoints.map(([key], i) => [key, summary(samples[i].times, samples[i].failures)]));
  const meetsTarget = combined.meets_target && Object.values(results).every((r) => r.meets_target);
  console.log(JSON.stringify({
    host, started_utc: new Date(performance.timeOrigin + start).toISOString(),
    fixture: { users: 30, authenticated_teachers: 1, classes: 1, duties: 60, tasks: 500, detail_bytes: 2048 },
    concurrency, seconds, elapsed_ms: round(elapsed), warmup: concurrency * endpoints.length * 2,
    ...combined, requests_per_second: round(combined.requests * 1000 / elapsed), results, errors,
    process_cpu_ms: round((after.cpu_us - before.cpu_us)/1000),
    process_cpu_percent_one_core: round((after.cpu_us - before.cpu_us)/(10 * elapsed)),
    rss_start_kib: before.rss_kib, rss_end_kib: after.rss_kib, lifetime_peak_kib: after.peak_kib,
    samples: readings.length, peak_http_connections: peak("http_connections"),
    peak_mysql_global_connections: peak("mysql_connections"), all_routes_meet_target: meetsTarget,
  }, null, 2));
  if (!meetsTarget) process.exitCode = 1;
}

if (process.argv.includes("--check")) {
  console.log(JSON.stringify(hardware(), null, 2));
  checkProfile();
} else {
  await withFixture(benchmark).catch(failed);
}
