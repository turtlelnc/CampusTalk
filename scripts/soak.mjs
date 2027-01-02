// Exercise persisted SSE cursors, process loss and uncertain writes. Startup
// recovery is explicitly scoped to the newly generated owner in this harness.
import { strict as assert } from "node:assert";
import { setTimeout as sleep } from "node:timers/promises";
import { failed, integer, load, withFixture } from "./capacity-harness.mjs";

async function subscribe(request, id, cursor) {
  const controller = new AbortController();
  const response = await request("tasks/" + id + "/events", {
    headers: { "Last-Event-ID": String(cursor) },
    signal: AbortSignal.any([controller.signal, AbortSignal.timeout(3_900_000)]),
  });
  assert.equal(response.status, 200);
  assert(response.headers.get("content-type")?.includes("text/event-stream"));
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  return {
    close: () => reader.cancel(),
    async next() {
      const timeout = setTimeout(() => controller.abort(), 10_000);
      try {
        for (;;) {
          const boundary = buffer.indexOf("\n\n");
          if (boundary < 0) {
            const { value, done } = await reader.read();
            if (done) { assert(!buffer); return null; }
            buffer += value;
            continue;
          }
          const block = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          if (block.startsWith(":")) continue;
          const [seq, type, raw] = block.split("\n");
          const data = JSON.parse(raw.slice(6));
          assert.equal(data.task_id, id);
          assert.equal(data.seq, ++cursor);
          assert.equal(seq, "id: " + cursor);
          assert.equal(type, "event: " + data.type);
          return data;
        }
      } finally { clearTimeout(timeout); }
    },
  };
}

async function exercise({ db, host, actor, request, start, stop, metrics }) {
  const { create, uid, hash } = await load("core");
  const { send } = await load("events");
  const owner = actor.id;
  const count = integer("CT_SOAK_STREAMS", 8, 64);
  const ticks = integer("CT_SOAK_SECONDS", 60, 3600);
  const task = await create(db, owner, "task", {
    seq: 0, session_id: uid(), model_id: "fixture", status: "waiting_input", artifacts: [],
  });
  const streams = await Promise.all(Array.from({ length: count }, () => subscribe(request, task.id, 0)));
  let disconnects = 0;
  let blockedReapprovals = 0;
  const first = await metrics(), readings = [first];
  const restartReadings = [];
  const begin = performance.now();
  for (let seq = 1; seq <= ticks; seq++) {
    await sleep(Math.max(0, begin + 1000 * seq - performance.now()));
    await db.$transaction((tx) => send(tx, task, "plan.updated", { fixture: seq }));
    await Promise.all(streams.map(async (stream, i) => {
      if (!stream) streams[i] = await subscribe(request, task.id, seq - 1);
      const event = await streams[i].next();
      assert.equal(event.payload.fixture, seq);
      if (seq < ticks && (seq + i) % 4 === 0) {
        await streams[i].close();
        streams[i] = null;
        disconnects++;
      }
    }));
    readings.push(await metrics());
  }
  const elapsed = performance.now() - begin;
  const last = readings.at(-1);
  const peak = (key) => Math.max(...[...readings, ...restartReadings].map((row) => row[key]));
  const draining = performance.now();
  await stop();
  for (const stream of streams) assert.equal(await stream.next(), null);
  const drainMs = Math.round(performance.now() - draining);
  await start();

  const snapshot = async (id) => {
    const response = await request("tasks/" + id);
    assert.equal(response.status, 200);
    return (await response.json()).data;
  };
  const paused = await snapshot(task.id);
  assert.equal(paused.runtime_status, "waiting_input");
  assert.equal(paused.last_seq, ticks);
  // Model an expired prefix by creating only a later event. Never delete rows.
  const gap = await create(db, owner, "task", { seq: 2, status: "completed" });
  await db.taskEvent.create({ data: { taskId: gap.id, seq: 2, type: "task.completed", payload: {} } });
  const expired = await request("tasks/" + gap.id + "/events");
  assert.equal(expired.status, 410);
  assert.equal((await expired.json()).error.code, "EVENT_HISTORY_EXPIRED");
  const anchor = await snapshot(gap.id);
  assert.equal(anchor.last_seq, 2);
  assert.equal(await (await subscribe(request, gap.id, anchor.last_seq)).next(), null);

  // Fixture state mirrors the transaction committed before an upstream write.
  // No model, campus credentials or external endpoints are configured.
  const uncertain = [];
  for (const kind of ["grading", "publication"]) {
    const id = uid(), approval = uid(), dedupe = hash([owner, kind, id]);
    const operation_hash = "sha256:" + hash([owner, approval]);
    const receipt = kind === "grading" ? { submissionId: "fixture", recognized: false } : undefined;
    await db.$transaction(async (tx) => {
      await create(tx, owner, "task", { seq: 0, status: "running", approval_id: approval }, "", id);
      await create(tx, owner, "approval", { taskId: id, status: "executing", receipt, operation_hash }, id, approval);
      await create(tx, owner, kind, { approval_id: approval }, id, uid(), dedupe);
    });
    uncertain.push({ id, approval, dedupe, receipt, operation_hash });
  }
  const abandoned = [uid(), uid()];
  await db.document.createMany({ data: abandoned.map((id, index) => ({
    id, owner, kind: "task", body: { seq: 0, status: index ? "queued" : "cancelling" },
  })) });
  const open = await subscribe(request, uncertain[0].id, 0);
  await stop(true);
  await open.next().then((event) => assert.equal(event, null), (error) => assert.equal(error.name, "TypeError"));
  const restartMs = [];
  for (let pass = 0; pass < 2; pass++) {
    const t = performance.now();
    await start();
    restartMs.push(Math.round(performance.now() - t));
    for (const id of [...abandoned, ...uncertain.map((item) => item.id)]) {
      const snap = await snapshot(id);
      assert.equal(snap.runtime_status, "interrupted");
      assert.equal(snap.last_seq, 2);
      const replay = await subscribe(request, id, 1);
      assert.equal((await replay.next()).type, "task.interrupted");
      assert.equal(await replay.next(), null);
    }
    for (const item of uncertain) {
      const { id, approval, dedupe, receipt, operation_hash } = item;
      assert.equal((await snapshot(id)).error, "VERIFY_IN_MSH");
      const record = await db.document.findUniqueOrThrow({ where: { id: approval } });
      assert.equal(record.body.status, "failed");
      assert.equal(record.body.error, "VERIFY_IN_MSH");
      assert.deepEqual(record.body.receipt, receipt);
      const marker = await db.document.findUniqueOrThrow({ where: { dedupe } });
      assert.equal(marker.body.approval_id, approval);
      assert.equal(await db.audit.count({ where: { owner, target: approval, action: "recovery.verify" } }), 1);
      const retry = await request("approvals/" + approval + "/decision", {
        method: "POST", body: JSON.stringify({ decision: "approve", operation_hash }),
      });
      assert.equal(retry.status, 409);
      blockedReapprovals++;
      await retry.body.cancel();
    }
    restartReadings.push(await metrics());
    if (!pass) await stop();
  }
  console.log(JSON.stringify({
    host, started_utc: new Date(performance.timeOrigin + begin).toISOString(),
    streams: count, ticks, delivered: count * ticks, reconnects: disconnects,
    elapsed_ms: Math.round(elapsed), graceful_drain_ms: drainMs,
    process_cpu_ms: Math.round((last.cpu_us - first.cpu_us) / 1000),
    rss_start_kib: first.rss_kib, rss_end_kib: last.rss_kib, lifetime_peak_kib: last.peak_kib,
    peak_http_connections: peak("http_connections"), peak_mysql_global_connections: peak("mysql_connections"),
      restart_samples: restartReadings.length,
      recovery: { restart_ms: restartMs, interrupted: new Set([...abandoned, ...uncertain.map((item) => item.id)]).size,
			quarantined: uncertain.length, blocked_reapprovals: blockedReapprovals,
			receipt_preserved: true, expired_cursor_410: true, duplicate_terminal_events: 0 },
  }, null, 2));
}

await withFixture(exercise).catch(failed);
