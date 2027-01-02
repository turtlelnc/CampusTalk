// Used only by the loopback benchmarks. Never run the application-wide
// startup scan, configure providers, or reuse a real login.
import { strict as assert } from "node:assert";
import { fork } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import os from "node:os";

export const origin = "http://127.0.0.1:5173";
const source = process.argv.includes("--source");
const secret = () => randomBytes(32).toString("hex");
export const load = (name) => import(new URL(
  "../apps/api/" + (source ? "src/" + name + ".ts" : "dist/apps/api/src/" + name + ".js"),
  import.meta.url,
));

export function integer(name, fallback, max) {
  const n = Number(process.env[name] ?? fallback);
  assert(Number.isInteger(n) && n > 0 && n <= max, "Invalid " + name);
  return n;
}

function cgroup(file) {
  try { return readFileSync("/sys/fs/cgroup/" + file, "utf8").trim(); }
  catch { return null; }
}
export function hardware() {
  const cpu = cgroup("cpu.max");
  const [quota, period] = (cpu ?? "").split(" ").map(Number);
  const memory = cgroup("memory.max");
  return {
    node: process.version, source: source ? "tsx" : "compiled",
    os: [os.platform(), os.release(), os.arch()].join(" "),
    processor: os.cpus()[0]?.model, logical_cpus: os.cpus().length,
    visible_memory_mib: Math.round(os.totalmem()/2**20),
    cgroup_cpu_max: cpu, cgroup_memory_max: memory,
    cpu_quota: quota/period || null, memory_limit_mib: Number(memory)/2**20 || null,
  };
}

export function checkProfile() {
  const profile = process.env.CT_CAPACITY_PROFILE;
  const host = hardware();
  if (profile) {
    assert(["1x1", "2x2", "2x4"].includes(profile), "Unknown CT_CAPACITY_PROFILE");
    const [cpus, gib] = profile.split("x").map(Number);
    assert(host.cpu_quota === cpus && host.memory_limit_mib === gib * 1024,
      "Requested profile differs from the visible cgroup v2 limits");
  }
  return host;
}

function isolatedDatabase() {
  const url = URL.parse(process.env.DATABASE_URL ?? "");
  const safe = ["connection_limit", "pool_timeout", "connect_timeout", "socket_timeout"];
  assert(process.env.NODE_ENV !== "production" && url?.protocol === "mysql:" &&
    url.hostname === "127.0.0.1" && url.pathname === "/campustalk_test" && !url.hash &&
    [...url.searchParams].every(([key, value]) => safe.includes(key) &&
      /^[1-9]\d{0,2}$/.test(value) && url.searchParams.getAll(key).length === 1),
    "Use an isolated mysql://...@127.0.0.1:PORT/campustalk_test database");
  if (!url.searchParams.has("connection_limit")) url.searchParams.set("connection_limit", "5");
  return url;
}

// The API runs in its own Node process. RSS and CPU exclude the driver and
// seeding. A hard stop is deliberately restricted to this child process.
async function worker() {
  isolatedDatabase();
  let attemptedOutbound = 0;
  globalThis.fetch = async () => { attemptedOutbound++; throw Error("Outbound request disabled"); };
  const { db } = await load("core");
  const { app } = await load("app");
  const { recover, hasRunningTasks } = await load("runtime");
  const { managedServer } = await load("operations");
  const service = managedServer(app());
  process.once("disconnect", () => process.exit(1));
  async function shutdown() {
    const ok = await service.stop(hasRunningTasks, () => db.$disconnect());
    process.exit(ok && !attemptedOutbound ? 0 : 1);
  }
  process.once("SIGTERM", () => { void shutdown(); });
  const { CT_CAPACITY_OWNER: owner, CT_CAPACITY_SCHOOL: schoolId } = process.env;
  assert(owner && schoolId);
  const actor = await db.user.findUniqueOrThrow({ where: { id: owner } });
  assert(actor.schoolId === schoolId && actor.username === "capacity_" + owner);
  await recover(owner);
  service.server.listen(0, "127.0.0.1");
  await once(service.server, "listening");
  service.ready();
  process.on("message", (message) => {
    if (message === "crash") process.exit(42);
    if (message === "shutdown") { void shutdown(); return; }
    service.server.getConnections((_error, connections) => {
      const cpu = process.cpuUsage();
      process.send({
        cpu_us: cpu.user + cpu.system,
        rss_kib: Math.round(process.memoryUsage.rss()/1024),
        peak_kib: process.resourceUsage().maxRSS,
        http_connections: connections, attemptedOutbound,
      });
    });
  });
  process.send({ port: service.server.address().port });
}

if (process.argv.includes("--worker") && process.send) {
  await worker().catch(() => process.exit(1));
}

export async function withFixture(run) {
  const host = checkProfile();
  const url = isolatedDatabase();
  const env = {
    NODE_ENV: "test", DATABASE_URL: url.href,
    APP_SECRET: secret(), ENCRYPTION_KEY: secret(), FRONTEND_ORIGIN: origin,
  };
  Object.assign(process.env, env);
  const { db, uid, password } = await load("core");
  const owner = uid(), schoolId = uid(), raw = secret();
  let child, exited, base, cookie;
  async function receive() {
    const [result] = await once(child, "message", { signal: AbortSignal.timeout(30_000) });
    return result;
  }
  async function start() {
    child = fork(new URL(import.meta.url), source ? ["--worker", "--source"] : ["--worker"], {
      stdio: ["ignore", "ignore", "ignore", "ipc"],
      env: { PATH: process.env.PATH, ...env, CT_CAPACITY_OWNER: owner, CT_CAPACITY_SCHOOL: schoolId },
    });
    exited = once(child, "exit");
    const result = await receive();
    assert(Number.isInteger(result.port));
    base = "http://127.0.0.1:" + result.port + "/api/v1/";
    const res = await fetch(base + "health", { signal: AbortSignal.timeout(5000), redirect: "error" });
    assert(res.status === 200 && (await res.json()).data.status === "ok");
  }
  async function stop(crash = false) {
    if (crash) child.send("crash");
    else if (process.platform === "win32") child.send("shutdown");
    else child.kill("SIGTERM");
    const [code] = await exited;
    child = undefined;
    assert.equal(code, crash ? 42 : 0);
  }
  async function request(path, options = {}) {
    return fetch(base + path, {
      signal: AbortSignal.timeout(5000), ...options, redirect: "error",
      headers: {
        Origin: origin, "X-CampusTalk": "1", ...(cookie ? { cookie } : {}),
        ...(options.body ? { "Content-Type": "application/json" } : {}), ...options.headers,
      },
    });
  }
  async function metrics() {
    const response = receive();
    child.send("sample");
    const server = await response;
    assert.equal(server.attemptedOutbound, 0);
    const [row] = await db.$queryRaw`SHOW GLOBAL STATUS LIKE 'Threads_connected'`;
    return { ...server, mysql_connections: Number(row.Value) };
  }
  try {
    const [info] = await db.$queryRaw`SELECT DATABASE() AS name, VERSION() AS version`;
    assert.equal(info.name, "campustalk_test");
    host.mysql = info.version;
    host.api_pool_limit = Number(url.searchParams.get("connection_limit"));
    const username = "capacity_" + owner;
    const actor = await db.user.create({
      data: { id: owner, username, role: "TEACHER", schoolId, password: await password(raw) },
    });
    await start();
    const login = await request("auth/login", {
      method: "POST", body: JSON.stringify({ username, password: raw }),
    });
    assert(login.status === 200 && (await login.json()).data.id === actor.id);
    cookie = login.headers.get("set-cookie").split(";")[0];
    await run({ db, host, actor, request, metrics, stop, start });
  } finally {
    try {
      if (child && child.exitCode === null && !child.signalCode) await stop();
    } finally {
      await db.$disconnect();
    }
  }
}

// Avoid printing exception objects, SQL, connection strings, or response bodies.
export function failed(error) {
  const frame = error.stack?.split("\n").find((line) => /scripts\/(capacity|soak)/.test(line));
  console.error("Capacity check failed", error.code ?? error.name, frame?.trim() ?? "");
  process.exitCode = 1;
}
