// Run from the repository root after pnpm build. Only generated users and loopback MySQL.
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { strict as assert } from "node:assert";
import { pathToFileURL } from "node:url";
const database = new URL(process.env.DATABASE_URL ?? "");
assert.equal(database.protocol,"mysql:");
assert.equal(database.hostname,"127.0.0.1");
assert.equal(database.pathname,"/campustalk_test");
const secret = () => randomBytes(32).toString("hex");
const origin = "http://127.0.0.1:5173";
Object.assign(process.env, { APP_SECRET:secret(), ENCRYPTION_KEY:secret(), FRONTEND_ORIGIN:origin });
const root = pathToFileURL(process.cwd()+"/apps/api/dist/apps/api/src/");
const { db, uid, password } = await import(new URL("core.js",root));
const {app} = await import(new URL("app.js",root));
const server=app().listen(0,"127.0.0.1");
await once(server,"listening");
const base="http://127.0.0.1:"+server.address().port+"/api/v1/";
const pw=secret(), username=uid();
const actor=await db.user.create({data:{schoolId:uid(),role:"TEACHER",username,password:await password(pw)}});
const tasks=500, concurrency=4, iterations=40, warmup=4;
try {
  const auth=await fetch(base+"auth/login",{method:"POST",headers:{"Content-Type":"application/json","X-CampusTalk":"1",Origin:origin},body:JSON.stringify({username,password:pw})});
  assert.equal(auth.status,200);
  await auth.text();
  const cookie=auth.headers.get("set-cookie").split(";")[0];
  await db.document.createMany({data:Array.from({length:tasks},(_,i)=>({owner:actor.id,kind:"task",body:{session_id:uid(),model_id:"fixture",seq:0,status:"completed",summary:"fixture "+i,artifacts:[],detail:"a".repeat(2048)}}))});
  const durations=[];
  async function consume(i) {
    const t=performance.now();
    const res=await fetch(base+"tasks?limit=20",{headers:{cookie,Origin:origin}});
    const body=await res.json();
    assert.equal(res.status,200);
    assert.equal(body.data.items.length,20);
    assert(body.data.next_cursor);
    if(i>=0) durations.push(performance.now()-t);
  }
  for(let i=0;i<warmup;i++) await consume(-1);
  const cpu=process.cpuUsage(),start=performance.now();
  await Promise.all(Array.from({length:concurrency},async()=>{for(let i=0;i<iterations;i++)await consume(i)}));
  const wall=performance.now()-start, usage=process.cpuUsage(cpu);
  durations.sort((a,b)=>a-b);
  const q=x=>durations[Math.ceil(x*durations.length)-1];
  console.log(JSON.stringify({node:process.version,tasks,concurrency,warmup,requests:durations.length,wall_ms:wall,
    p50:q(.5),p95:q(.95),p99:q(.99),throughput:durations.length*1000/wall,cpu_ms:(usage.user+usage.system)/1000,
    rss_peak_kib:process.resourceUsage().maxRSS,heap_bytes:process.memoryUsage().heapUsed}));
} finally {
  server.close();
  await db.$transaction([
    db.document.deleteMany({where:{owner:actor.id,kind:"task"}}),
    db.session.deleteMany({where:{owner:actor.id}}),
    db.user.delete({where:{id:actor.id}})
  ]);
  await db.$disconnect();
}
